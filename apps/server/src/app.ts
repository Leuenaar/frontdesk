/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/app.ts
 * TUJUAN  : Semua jalur HTTP: config widget, chat, booking, dashboard
 *           pemilik, data halaman demo, dan file tampilan (widget.js,
 *           halaman produk, demo, dashboard). Termasuk CORS supaya widget
 *           bisa dipasang di website klien.
 * BAGIAN  : 1 Dependensi  2 CORS per bisnis  3 Kunci dashboard
 *           4 Jalur publik  5 Chat dan booking  6 Dashboard  7 File tampilan
 *           8 Error
 * KALAU DIMINTA MENGUBAH
 *   - Domain klien yang boleh memasang widget: tenant.json (allowedOrigins)
 *   - Batas booking per alamat (5 per jam): BAGIAN 5 (JOB_LIMIT)
 *   - Ukuran maksimal permintaan (32kb): BAGIAN 4
 * ========================================================================== */
import { timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { chatRequestSchema, jobRequestSchema } from "@frontdesk/core";
import { maskJob, overview } from "./admin";
import { handleChat, type ChatDeps } from "./chat";
import { createJob, JobError, type JobDeps } from "./jobs";
import { JOB_STATUSES, type JobStatus } from "./store/types";
import { publicConfig, siteData, type LoadedTenant, type Registry } from "./tenants";

// ===== BAGIAN 1: Dependencies =====
export interface AppDeps {
  registry: Registry;
  chat: ChatDeps;
  jobs: JobDeps;
  env: Record<string, string | undefined>;
  trustProxy: number;
  webDist?: string;
  mode: "ai" | "mock";
  log?: (message: string) => void;
}

// ===== BAGIAN 2: CORS for each business =====
function allowOrigin(req: Request, res: Response, tenant: LoadedTenant["tenant"]): void {
  const origin = req.get("origin");
  if (!origin) return;
  const sameHost = (() => {
    try {
      return new URL(origin).host === req.get("host");
    } catch {
      return false;
    }
  })();
  // Demo businesses can be previewed on any website; real ones only on the domains in their config.
  if (sameHost || tenant.demo || tenant.allowedOrigins.includes(origin)) {
    res.set("access-control-allow-origin", origin);
    res.set("vary", "Origin");
    res.set("access-control-allow-headers", "content-type");
    res.set("access-control-allow-methods", "GET, POST, OPTIONS");
    res.set("access-control-max-age", "600");
  }
}

// ===== BAGIAN 3: Dashboard key =====
function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Real businesses need their token. Demo businesses are open, with contacts masked. */
function adminAccess(req: Request, tenant: LoadedTenant["tenant"], env: AppDeps["env"]): "full" | "demo" | "denied" {
  const token = env[tenant.admin.tokenEnv];
  const given = (req.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (token && token.length >= 12 && given && safeEqual(given, token)) return "full";
  return tenant.demo ? "demo" : "denied";
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", deps.trustProxy);
  app.use((_req, res, next) => {
    res.set("x-content-type-options", "nosniff");
    res.set("referrer-policy", "strict-origin-when-cross-origin");
    next();
  });

  // ===== BAGIAN 4: Public routes =====
  app.use("/api", express.json({ limit: "32kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, mode: deps.mode, tenants: [...deps.registry.keys()] });
  });

  app.get("/api/tenants", (_req, res) => {
    // Only demo businesses are listed (for the product page's switcher).
    res.json(
      [...deps.registry.values()]
        .filter((l) => l.tenant.demo)
        .map(({ tenant: t }) => ({ slug: t.slug, name: t.name, vertical: t.vertical, color: t.brand.color, initials: t.brand.initials, tagline: t.brand.tagline })),
    );
  });

  const tenantOf = (req: Request, res: Response): LoadedTenant | undefined => {
    const loaded = deps.registry.get(String(req.params.slug));
    if (!loaded) res.status(404).json({ error: "Unknown business" });
    return loaded;
  };

  app.options("/api/t/:slug/*", (req, res) => {
    const loaded = deps.registry.get(String(req.params.slug));
    if (loaded) allowOrigin(req, res, loaded.tenant);
    res.status(204).end();
  });

  app.get("/api/t/:slug/config", (req, res) => {
    const loaded = tenantOf(req, res);
    if (!loaded) return;
    allowOrigin(req, res, loaded.tenant);
    res.set("cache-control", "public, max-age=60");
    res.json(publicConfig(loaded.tenant));
  });

  app.get("/api/t/:slug/site", (req, res) => {
    const loaded = tenantOf(req, res);
    if (!loaded) return;
    res.json(siteData(loaded));
  });

  // ===== BAGIAN 5: Chat and bookings =====
  app.post("/api/t/:slug/chat", async (req, res, next) => {
    try {
      const loaded = tenantOf(req, res);
      if (!loaded) return;
      allowOrigin(req, res, loaded.tenant);
      const parsed = chatRequestSchema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: "Invalid request", issues: parsed.error.issues.slice(0, 3).map((i) => i.message) });
      const { status, reply } = await handleChat(deps.chat, loaded, parsed.data, req.ip);
      res.status(status).json(reply);
    } catch (e) {
      next(e);
    }
  });

  const JOB_LIMIT = { perHour: 5, perDay: 20 };
  const jobTimes = new Map<string, number[]>();
  app.post("/api/t/:slug/jobs", async (req, res, next) => {
    try {
      const loaded = tenantOf(req, res);
      if (!loaded) return;
      allowOrigin(req, res, loaded.tenant);
      const parsed = jobRequestSchema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: "Please check the form", issues: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`) });
      // The hidden field was filled: a bot. Answer like a success so it learns nothing, store nothing.
      if (parsed.data.website) return void res.json({ ok: true, ref: "OK", block: null });
      const key = `${loaded.tenant.slug}:${req.ip ?? "unknown"}`;
      const now = Date.now();
      const times = (jobTimes.get(key) ?? []).filter((t) => now - t < 86_400_000);
      if (times.filter((t) => now - t < 3_600_000).length >= JOB_LIMIT.perHour || times.length >= JOB_LIMIT.perDay) {
        return void res.status(429).json({ error: "Too many booking requests. Please message us on WhatsApp." });
      }
      const { job, block } = await createJob(deps.jobs, loaded.tenant, parsed.data);
      times.push(now);
      jobTimes.set(key, times);
      res.status(201).json({ ok: true, ref: job.ref, block });
    } catch (e) {
      if (e instanceof JobError) return void res.status(400).json({ error: e.message });
      next(e);
    }
  });

  // ===== BAGIAN 6: Owner dashboard =====
  app.get("/api/t/:slug/admin/overview", async (req, res, next) => {
    try {
      const loaded = tenantOf(req, res);
      if (!loaded) return;
      const access = adminAccess(req, loaded.tenant, deps.env);
      if (access === "denied") return void res.status(401).json({ error: "Wrong or missing dashboard key" });
      const jobs = await deps.jobs.store.listJobs(loaded.tenant.slug, 500);
      const unanswered = await deps.jobs.store.listUnanswered(loaded.tenant.slug, 500);
      const now = deps.jobs.now?.() ?? new Date();
      res.set("cache-control", "no-store");
      res.json({
        access,
        tenant: { slug: loaded.tenant.slug, name: loaded.tenant.name, demo: loaded.tenant.demo, brand: loaded.tenant.brand, retentionDays: loaded.tenant.retentionDays },
        overview: overview(loaded.tenant, jobs, unanswered, now),
        jobs: jobs.slice(0, 100).map((j) => (access === "full" ? j : maskJob(j))),
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/t/:slug/admin/jobs/:ref", async (req, res, next) => {
    try {
      const loaded = tenantOf(req, res);
      if (!loaded) return;
      if (adminAccess(req, loaded.tenant, deps.env) === "denied") return void res.status(401).json({ error: "Wrong or missing dashboard key" });
      const status = (req.body as { status?: string })?.status;
      if (!JOB_STATUSES.includes(status as JobStatus)) return void res.status(400).json({ error: `status must be one of ${JOB_STATUSES.join(", ")}` });
      const job = await deps.jobs.store.updateJob(loaded.tenant.slug, String(req.params.ref), { status: status as JobStatus });
      if (!job) return void res.status(404).json({ error: "Unknown job" });
      res.json({ ok: true, status: job.status });
    } catch (e) {
      next(e);
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // ===== BAGIAN 7: Web pages and the widget script =====
  const dist = deps.webDist;
  if (dist && existsSync(dist)) {
    const page = (file: string) => (_req: Request, res: Response) => {
      res.set("cache-control", "no-cache");
      res.sendFile(join(dist, file));
    };
    app.get("/", page("index.html"));
    app.get("/demo/:slug", page("demo.html"));
    app.get("/admin", (req, res) => {
      res.set("x-frame-options", "DENY");
      page("admin.html")(req, res);
    });
    app.get("/widget.js", (_req, res) => {
      res.set("cache-control", "public, max-age=300");
      res.set("access-control-allow-origin", "*");
      res.sendFile(join(dist, "widget.js"));
    });
    app.use(express.static(dist, { index: false, maxAge: "7d" }));
  }

  // ===== BAGIAN 8: Errors =====
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { type?: string; status?: number; message?: string };
    if (e?.type === "entity.parse.failed") return void res.status(400).json({ error: "Invalid JSON" });
    if (e?.type === "entity.too.large") return void res.status(413).json({ error: "Request too large" });
    deps.log?.(`unhandled error: ${e?.message ?? String(err)}`);
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
