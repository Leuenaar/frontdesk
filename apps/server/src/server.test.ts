import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { parseTenant, type ChatReply, type Intake } from "@frontdesk/core";
import { createAnthropicClient, extractJson, type ModelClient } from "./ai/anthropic";
import { createAiBrain } from "./ai/brain";
import { createApp } from "./app";
import { boot } from "./boot";
import { createFakeEmbedder } from "@frontdesk/embed";
import { chunkMarkdown, priceChunks } from "./knowledge/chunk";
import { createLimiter } from "./limiter";
import { notifyOwner, signBody } from "./notify";
import { loadSettings, ROOT } from "./settings";
import { createFileStore, createMemoryStore, createSupabaseStore } from "./store/stores";
import { maskPersonal, type JobRecord } from "./store/types";
import { loadTenants } from "./tenants";

let modelCalls = 0;
let modelDown = false;
const scripted: ModelClient = {
  async complete({ system, user }) {
    modelCalls++;
    if (modelDown) throw new Error("model unavailable");
    const msg = /<message>([\s\S]*?)<\/message>/.exec(user)?.[1] ?? "";
    let out: unknown;
    if (system.startsWith("You read messages")) {
      if (/3 units.*chemical wash/i.test(msg)) out = { lang: "en", query: "price chemical wash 3 units", intent: "price", service: "chemical_wash", qty: 3, when: "weekend", slot: null, issue: null, area: "teleport" };
      else if (/warranty/i.test(msg)) out = { lang: "en", query: "workmanship warranty length", intent: "question" };
      else if (/保修/.test(msg)) out = { lang: "zh", query: "how long is the warranty", intent: "question" };
      else if (/drone/i.test(msg)) out = { lang: "en", query: "drone delivery", intent: "question" };
      else if (/football/i.test(msg)) out = { lang: "en", query: "football scores", intent: "out_of_scope" };
      else if (/hot plug/i.test(msg)) out = { lang: "en", query: "is a hot plug a problem", intent: "question", issue: "burning" };
      else if (/cut off/i.test(msg)) return { text: "", stopReason: "max_tokens", inputTokens: 1000, outputTokens: 300 };
      else if (/person/i.test(msg)) out = { lang: "en", query: "talk to a person", intent: "human" };
      else out = { lang: "en", query: msg, intent: "small_talk" };
    } else {
      const ids = [...user.matchAll(/<excerpt id="([^"]+)"/g)].map((m) => m[1]!);
      if (/warranty/.test(user) && ids.includes("about#warranty")) {
        out = { found: true, answer: /zh/.test(system) || /Simplified Chinese/.test(system) ? "所有保养工作有 90 天施工保修。" : "All servicing work has a 90-day workmanship warranty.", used: ["about#warranty", "made-up#id"] };
      } else out = { found: false, answer: "", used: [] };
    }
    return { text: "```json\n" + JSON.stringify(out) + "\n```", stopReason: "end_turn", inputTokens: 1000, outputTokens: 80 };
  },
};

const sent: Array<{ url: string; body: string; headers: Record<string, string> }> = [];
const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
  sent.push({ url: String(url), body: String(init?.body ?? ""), headers: (init?.headers ?? {}) as Record<string, string> });
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
}) as typeof fetch;

const env: Record<string, string> = {
  AIRCON_ADMIN_TOKEN: "owner-key-123456",
  AIRCON_TELEGRAM_BOT_TOKEN: "123:abc",
  AIRCON_TELEGRAM_CHAT_ID: "-100",
  AIRCON_WEBHOOK_URL: "https://hooks.example/job",
  AIRCON_WEBHOOK_SECRET: "s3cret",
};
let base = "";
let close: () => void = () => {};
const store = createMemoryStore();

before(async () => {
  const settings = loadSettings({ EMBEDDINGS: "fake", STORE: "memory", RATE_LIMIT_PER_10_MIN: "10" });
  const b = await boot(settings, env, () => {}, { brain: createAiBrain(scripted, { router: "low", answer: "low" }), store, fetchFn: fakeFetch });
  const app = createApp({ registry: b.registry, chat: b.chat, jobs: { ...b.jobs, notify: { ...b.jobs.notify, sendMail: async () => {} } }, env, trustProxy: 0, mode: "ai" });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
after(() => close());

const sid = "11111111-1111-4111-8111-111111111111";
async function chat(body: Record<string, unknown>, slug = "aircon", headers: Record<string, string> = {}): Promise<{ status: number; reply: ChatReply }> {
  const res = await fetch(`${base}/api/t/${slug}/chat`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ sessionId: sid, ...body }) });
  return { status: res.status, reply: (await res.json()) as ChatReply };
}
const texts = (r: ChatReply) => r.blocks.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join(" | ");

let doneIntake: Intake = {};
test("buttons walk a booking to an estimate without calling the model", async () => {
  const before = modelCalls;
  let r = (await chat({ action: { type: "start", flow: "problem" } })).reply;
  assert.ok(r.blocks.some((b) => b.type === "choices"));
  r = (await chat({ action: { type: "set", field: "issue", value: "smell" }, intake: r.intake })).reply;
  r = (await chat({ action: { type: "set", field: "service", value: "chemical_overhaul" }, intake: r.intake })).reply;
  r = (await chat({ action: { type: "set", field: "qty", value: 2 }, intake: r.intake })).reply;
  r = (await chat({ action: { type: "set", field: "when", value: "this_week" }, intake: r.intake })).reply;
  r = (await chat({ action: { type: "set", field: "slot", value: "morning" }, intake: r.intake })).reply;
  r = (await chat({ action: { type: "set", field: "area", value: "west" }, intake: r.intake })).reply;
  const est = r.blocks.find((b) => b.type === "estimate");
  assert.ok(est && est.type === "estimate");
  assert.equal(est.estimate.total, Math.round(32000 * 1.09));
  assert.equal(r.left, 1);
  r = (await chat({ action: { type: "book" }, intake: r.intake })).reply;
  assert.equal(r.intake.stage, "contact");
  doneIntake = r.intake;
  assert.equal(modelCalls, before, "no model call for button taps");
});

test("a booking is stored with the server's own price and the owner is notified", async () => {
  sent.length = 0;
  const res = await fetch(`${base}/api/t/aircon/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId: sid, lang: "en", intake: doneIntake, contact: { name: "Mei Ling", phone: "+65 9876 5432", preferred: "call", email: "" }, consent: true }),
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as { ref: string; block: { type: string; whatsapp: { url: string } } };
  assert.match(body.ref, /^LA-[2-9A-Z]{4}$/);
  assert.equal(body.block.type, "job");
  assert.match(decodeURIComponent(body.block.whatsapp.url), /Chemical overhaul × 2 units/);
  await new Promise((r) => setTimeout(r, 50));
  const jobs = await store.listJobs("aircon");
  assert.equal(jobs[0]!.estimateTotal, 34880);
  assert.equal(jobs[0]!.contact.email, undefined, "an empty email is not stored");
  assert.deepEqual(jobs[0]!.notify, { telegram: "sent", email: "off", webhook: "sent" });
  const hook = sent.find((s) => s.url === "https://hooks.example/job")!;
  assert.equal(hook.headers["x-frontdesk-signature"], signBody(hook.body, "s3cret"));
  const tg = sent.find((s) => s.url.includes("api.telegram.org"))!;
  assert.match(JSON.parse(tg.body).text, /New booking request LA-/);
});

test("a typed request fills the booking; ids the model invents are dropped", async () => {
  const { reply } = await chat({ message: "how much for 3 units chemical wash this weekend?" });
  assert.equal(reply.kind, "flow");
  assert.equal(reply.intake.service, "chemical_wash");
  assert.equal(reply.intake.qty, 3);
  assert.equal(reply.intake.when, "weekend");
  assert.equal(reply.intake.area, undefined, "the made-up area 'teleport' is ignored");
  assert.match(texts(reply), /Got it: Chemical wash × 3 units/);
});

test("answers come only from the business's pages, with sources; made-up source ids are removed", async () => {
  const { reply } = await chat({ message: "What warranty do you give?" });
  assert.equal(reply.kind, "answer");
  const sources = reply.blocks.find((b) => b.type === "sources");
  assert.ok(sources && sources.type === "sources");
  assert.deepEqual(sources.items.map((i) => i.url), ["/demo/aircon#warranty"]);
});

test("the answer follows the visitor's language", async () => {
  const { reply } = await chat({ message: "保修多久？" });
  assert.equal(reply.lang, "zh");
  assert.match(texts(reply), /90 天/);
  assert.match((reply.blocks.find((b) => b.type === "sources") as { label: string }).label, /的页面/);
});

test("internal wording never reaches the visitor", async () => {
  const tenant = parseTenant(JSON.parse(readFileSync(join(ROOT, "tenants/aircon/tenant.json"), "utf8")));
  const chunk = priceChunks(tenant)[0]!;
  const shown = async (answer: string) => {
    const client: ModelClient = { complete: async () => ({ text: JSON.stringify({ found: true, answer, used: [chunk.id] }), stopReason: "end_turn", inputTokens: 1, outputTokens: 1 }) };
    return (await createAiBrain(client, { router: "low", answer: "low" }).answer({ tenant, message: "who pays for parking?", query: "parking", lang: "en", hits: [{ chunk, score: 1 }], history: [] })).text;
  };
  const cases = [
    ["The excerpts do not mention parking.", "Our pages do not mention parking."],
    ["Please check the provided excerpts.", "Please check our pages."],
    ["The excerpt does not say.", "Our page does not say."],
    ["An excerpt lists the fee.", "A page lists the fee."],
    ["There is an excerpt about it.", "There is a page about it."],
    ["Each excerpt gives one price.", "Each page gives one price."],
    ["No excerpt covers parking.", "No page covers parking."],
    ["These excerpts and our excerpts agree.", "These pages and our pages agree."],
    ["Excerpts do not cover it.", "Pages do not cover it."],
    ["We charge S$60 for the visit.", "We charge S$60 for the visit."],
  ] as const;
  for (const [from, to] of cases) assert.equal(await shown(from), to);
});

test("no answer in the pages: a plain 'I don't have that', WhatsApp, and a masked log entry", async () => {
  const { reply } = await chat({ message: "Do you deliver by drone? call me at 91234567" });
  assert.equal(reply.kind, "not_found");
  assert.ok(reply.blocks.some((b) => b.type === "handoff"));
  await new Promise((r) => setTimeout(r, 20));
  const logged = await store.listUnanswered("aircon");
  assert.equal(logged[0]!.question, "Do you deliver by drone? call me at [number]");
});

test("out of scope and asking for a person", async () => {
  assert.equal((await chat({ message: "who won the football?" })).reply.kind, "out_of_scope");
  const human = (await chat({ message: "can I speak to a person" })).reply;
  assert.equal(human.kind, "handoff");
  assert.match(decodeURIComponent((human.blocks[0] as { url: string }).url), /speak to a person/);
});

test("danger words get the safety card without any model call", async () => {
  const before = modelCalls;
  const { reply } = await chat({ message: "my aircon is sparking and smoking!!" });
  assert.equal(reply.kind, "emergency");
  const card = reply.blocks.find((b) => b.type === "emergency");
  assert.ok(card && card.type === "emergency" && card.contacts[0]!.phone === "995");
  assert.equal(modelCalls, before);
});

test("a danger worded as a question still gets the safety card", async () => {
  const { reply } = await chat({ message: "hot plug on my aircon, is that ok?" });
  assert.equal(reply.kind, "emergency");
  assert.ok(reply.blocks.some((b) => b.type === "emergency"));
});

test("a cut off reply from the model hands over to keyword matching", async () => {
  const { reply } = await chat({ message: "Book general servicing 2 units tomorrow, cut off" }, "aircon", { "x-forwarded-for": "10.0.0.11" });
  assert.equal(reply.kind, "flow");
  assert.equal(reply.intake.service, "general_servicing");
});

test("when the model is down the visitor still gets a useful reply", async () => {
  modelDown = true;
  try {
    const flow = (await chat({ message: "Book general servicing 2 units tomorrow" }, "aircon", { "x-forwarded-for": "10.0.0.9" })).reply;
    assert.equal(flow.kind, "flow", "keyword understanding takes over");
    assert.equal(flow.intake.service, "general_servicing");
    const q = (await chat({ message: "What warranty do you give?" }, "aircon", { "x-forwarded-for": "10.0.0.9" })).reply;
    assert.equal(q.kind, "error");
    assert.ok(q.blocks.some((b) => b.type === "handoff"));
  } finally {
    modelDown = false;
  }
});

test("typed messages are limited per address; button taps and emergencies still work", async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await chat({ message: "hello there" }, "plumbing");
  assert.equal(last!.status, 429);
  assert.equal(last!.reply.kind, "rate_limited");
  assert.equal((await chat({ action: { type: "start", flow: "price" } }, "plumbing")).status, 200);
  assert.equal((await chat({ message: "burst pipe, water everywhere" }, "plumbing")).reply.kind, "emergency");
});

test("bookings: incomplete or tampered choices are refused, the hidden field stores nothing", async () => {
  const post = (body: unknown) => fetch(`${base}/api/t/renovation/jobs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const contact = { name: "Raj", phone: "+65 8123 4567", preferred: "whatsapp" };
  assert.equal((await post({ sessionId: sid, lang: "en", intake: { service: "kitchen" }, contact, consent: true })).status, 400);
  assert.equal((await post({ sessionId: sid, lang: "en", intake: { service: "gold_taps", when: "this_week", slot: "morning", area: "hdb" }, contact, consent: true })).status, 400);
  assert.equal((await post({ sessionId: sid, lang: "en", intake: { service: "site_visit", when: "this_week", slot: "morning", area: "hdb" }, contact, consent: false })).status, 400);
  const trap = await post({ sessionId: sid, lang: "en", intake: { service: "site_visit", when: "this_week", slot: "morning", area: "hdb" }, contact, consent: true, website: "http://spam" });
  assert.equal(trap.status, 200);
  assert.equal((await store.listJobs("renovation")).length, 0);
  const ok = await post({ sessionId: sid, lang: "ms", intake: { service: "site_visit", when: "this_week", slot: "morning", area: "hdb" }, contact, consent: true });
  assert.equal(ok.status, 201);
  assert.equal((await store.listJobs("renovation"))[0]!.estimateTotal, 0);
});

test("dashboard: demo view hides contacts, the owner's key shows them, status can change", async () => {
  const demo = (await (await fetch(`${base}/api/t/aircon/admin/overview`)).json()) as { access: string; jobs: JobRecord[]; overview: { pipeline: number } };
  assert.equal(demo.access, "demo");
  assert.equal(demo.jobs[0]!.contact.name, "M•••");
  assert.ok(demo.overview.pipeline >= 34880);
  const full = (await (await fetch(`${base}/api/t/aircon/admin/overview`, { headers: { authorization: "Bearer owner-key-123456" } })).json()) as { access: string; jobs: JobRecord[] };
  assert.equal(full.access, "full");
  assert.equal(full.jobs[0]!.contact.name, "Mei Ling");
  const ref = full.jobs[0]!.ref;
  const upd = await fetch(`${base}/api/t/aircon/admin/jobs/${ref}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "booked" }) });
  assert.equal(upd.status, 200);
  assert.equal((await store.listJobs("aircon"))[0]!.status, "booked");
  const bad = await fetch(`${base}/api/t/aircon/admin/jobs/${ref}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "paid" }) });
  assert.equal(bad.status, 400);
});

test("public config never exposes notification or admin settings; CORS answers demo origins", async () => {
  const res = await fetch(`${base}/api/t/aircon/config`, { headers: { origin: "https://some-shop.example" } });
  const text = await res.text();
  assert.doesNotMatch(text, /TELEGRAM|ADMIN_TOKEN|tokenEnv|notify/);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://some-shop.example");
  assert.equal((await fetch(`${base}/api/t/nobody/config`)).status, 404);
  assert.equal((await fetch(`${base}/api/t/aircon/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" })).status, 400);
  assert.equal((await chat({ message: "x".repeat(501) })).status, 400);
});

const sampleJob = (ref: string, createdAt: string): JobRecord => ({
  ref,
  tenant: "aircon",
  createdAt,
  status: "new",
  afterHours: false,
  lang: "en",
  intake: { service: "general_servicing", qty: 2 },
  serviceName: "General servicing",
  summary: [],
  estimateTotal: 10900,
  estimateKind: "exact",
  currency: "SGD",
  contact: { name: "A", phone: "+65 1", preferred: "whatsapp" },
  notify: {},
});

test("file store: append, list newest first, update, purge, and a broken line is skipped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fd-"));
  const fs = createFileStore(dir);
  await Promise.all([fs.addJob(sampleJob("NG-AAAA", "2026-01-01T00:00:00Z")), fs.addJob(sampleJob("NG-BBBB", "2026-02-01T00:00:00Z"))]);
  assert.deepEqual((await fs.listJobs("aircon")).map((j) => j.ref), ["NG-BBBB", "NG-AAAA"]);
  await fs.updateJob("aircon", "NG-AAAA", { status: "done" });
  assert.equal((await fs.listJobs("aircon")).find((j) => j.ref === "NG-AAAA")!.status, "done");
  const { appendFileSync } = await import("node:fs");
  appendFileSync(join(dir, "aircon", "jobs.jsonl"), '{"ref": "half');
  assert.equal((await fs.listJobs("aircon")).length, 2);
  assert.deepEqual(await fs.purge("aircon", "2026-01-15T00:00:00Z"), { jobs: 1, unanswered: 0 });
  assert.deepEqual((await fs.listJobs("aircon")).map((j) => j.ref), ["NG-BBBB"]);
});

test("Supabase store sends the right PostgREST requests", async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", ...(init?.body ? { body: String(init.body) } : {}) });
    const rows = String(url).includes("select=data") ? [{ data: sampleJob("NG-CCCC", "2026-03-01T00:00:00Z"), status: "contacted" }] : [];
    return new Response(JSON.stringify(rows), { status: 200 });
  }) as typeof fetch;
  const sb = createSupabaseStore({ url: "https://x.supabase.co", key: "k" }, f);
  await sb.addJob(sampleJob("NG-CCCC", "2026-03-01T00:00:00Z"));
  const list = await sb.listJobs("aircon", 5);
  assert.equal(list[0]!.status, "contacted");
  await sb.purge("aircon", "2026-01-01T00:00:00Z");
  assert.equal(calls[0]!.url, "https://x.supabase.co/rest/v1/fd_jobs");
  assert.match(calls[1]!.url, /fd_jobs\?tenant=eq\.aircon&select=data,status&order=created_at\.desc&limit=5/);
  assert.ok(calls.some((c) => c.method === "DELETE" && /created_at=lt\./.test(c.url)));
});

const aircon = parseTenant(JSON.parse(readFileSync(join(ROOT, "tenants/aircon/tenant.json"), "utf8")));

test("markdown is split per ## heading with one anchor per section", () => {
  const chunks = chunkMarkdown("faq", "---\ntitle: FAQ\nurl: /demo/x#faq\n---\n# FAQ\n## How often?\nEvery 3 months.\n\n## Do you sell units?\nYes.", "/");
  assert.deepEqual(chunks.map((c) => [c.id, c.url]), [["faq#how-often", "/demo/x#how-often"], ["faq#do-you-sell-units", "/demo/x#do-you-sell-units"]]);
});

test("the price list the AI reads is written from the same config as the price engine", () => {
  const text = priceChunks(aircon).find((c) => c.id === "prices#general_servicing")!.text;
  assert.match(text, /S\$50 per unit for 1 to 2 units; S\$40 per unit for 3 to 4 units; S\$35 per unit for 5 or more units/);
  assert.match(text, /before 9% GST/);
});

test("notifications: missing secrets mean 'off', failures are reported, never thrown", async () => {
  const failing = (async () => new Response("no", { status: 500 })) as unknown as typeof fetch;
  const job = sampleJob("NG-DDDD", new Date().toISOString());
  assert.deepEqual(await notifyOwner(aircon, job, { env: {}, fetchFn: failing }), { telegram: "off", email: "off", webhook: "off" });
  const r = await notifyOwner(aircon, job, { env, fetchFn: failing, log: () => {} });
  assert.deepEqual(r, { telegram: "failed", email: "off", webhook: "failed" });
});

async function smtpServer(): Promise<{ port: number; seen: { commands: string[]; message: string }; close: () => void }> {
  const seen = { commands: [] as string[], message: "" };
  const server = createServer((socket) => {
    let buffer = "";
    let inData = false;
    socket.on("error", () => {});
    socket.write("220 mail.test ESMTP\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          seen.message = buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          socket.write("250 queued\r\n");
          continue;
        }
        const end = buffer.indexOf("\r\n");
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        seen.commands.push(line);
        if (/^EHLO/i.test(line)) socket.write("250-mail.test\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH PLAIN/i.test(line)) socket.write("235 ok\r\n");
        else if (/^DATA/i.test(line)) {
          inData = true;
          socket.write("354 go ahead\r\n");
        } else if (/^QUIT/i.test(line)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  return { port: (server.address() as AddressInfo).port, seen, close: () => server.close() };
}

test("email job cards go out over SMTP; a dead mail server is reported, never thrown", async () => {
  const mail = await smtpServer();
  const job = sampleJob("NG-MAIL", new Date().toISOString());
  const smtp = { host: "127.0.0.1", port: mail.port, user: "desk", pass: "pw", from: "Frontdesk <desk@example.com>" };
  const mailEnv = { AIRCON_NOTIFY_EMAIL: "Owner <owner@example.com>" };
  const ok = await notifyOwner(aircon, job, { env: mailEnv, smtp });
  mail.close();
  assert.equal(ok.email, "sent");
  assert.ok(mail.seen.commands.includes(`AUTH PLAIN ${Buffer.from("\0desk\0pw").toString("base64")}`));
  assert.ok(mail.seen.commands.some((c) => /^MAIL FROM:<desk@example\.com>/.test(c)));
  assert.ok(mail.seen.commands.includes("RCPT TO:<owner@example.com>"));
  assert.match(mail.seen.message, /^Subject: New booking request NG-MAIL/m);
  const logged: string[] = [];
  const down = await notifyOwner(aircon, job, { env: mailEnv, smtp, log: (m) => logged.push(m) });
  assert.equal(down.email, "failed");
  assert.match(logged.join(), /email failed/);
  assert.ok(!logged.join().includes("pw"));
  const refused = await notifyOwner(aircon, job, { env: { AIRCON_NOTIFY_EMAIL: "not an address" }, smtp, log: () => {} });
  assert.equal(refused.email, "failed");
});

test("a broken business config stops the start and names the file and the field", async () => {
  const load = (change: (config: Record<string, any>) => void) => {
    const root = mkdtempSync(join(tmpdir(), "fd-tenants-"));
    const config = JSON.parse(readFileSync(join(ROOT, "tenants/aircon/tenant.json"), "utf8")) as Record<string, any>;
    change(config);
    mkdirSync(join(root, "aircon"));
    writeFileSync(join(root, "aircon", "tenant.json"), JSON.stringify(config));
    return loadTenants(root, createFakeEmbedder(), join(root, "cache"));
  };
  assert.equal((await load(() => {})).size, 1);
  const names = (field: string) => (e: Error) => e.message.includes("tenants/aircon/tenant.json") && e.message.includes(field);
  await assert.rejects(load((c) => (c.services[0].pricing.tiers[0].price = -5)), names("price"));
  await assert.rejects(load((c) => (c.contact.whatsapp = "+65 9000 0000")), names("whatsapp"));
  await assert.rejects(load((c) => delete c.hours.mon), names("mon"));
  await assert.rejects(load((c) => (c.modifiers[0].when.days = [9])), names("days"));
  await assert.rejects(load((c) => (c.issues[0].recommend = ["nope"])), names("unknown service"));
  await assert.rejects(load((c) => (c.slug = "other")), names("must match"));
});

test("model client: sends key, version and effort; reports API errors without the key", async () => {
  let seen: RequestInit | undefined;
  const ok = createAnthropicClient({ apiKey: "sk-test", model: "claude-haiku-5-5" }, (async (_u: string, init: RequestInit) => {
    seen = init;
    return new Response(JSON.stringify({ content: [{ type: "text", text: "hi" }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 2 } }));
  }) as unknown as typeof fetch);
  const c = await ok.complete({ system: "s", user: "u", maxTokens: 10, effort: "low" });
  assert.equal(c.text, "hi");
  assert.equal((seen!.headers as Record<string, string>)["x-api-key"], "sk-test");
  assert.deepEqual(JSON.parse(String(seen!.body)).output_config, { effort: "low" });
  const bad = createAnthropicClient({ apiKey: "sk-test", model: "m" }, (async () => new Response("invalid model", { status: 404 })) as unknown as typeof fetch);
  await assert.rejects(bad.complete({ system: "s", user: "u", maxTokens: 10 }), (e: Error) => /HTTP 404/.test(e.message) && !e.message.includes("sk-test"));
  assert.deepEqual(extractJson('text before {"a":1} after'), { a: 1 });
  assert.equal(extractJson("no json"), undefined);
});

test("limiter: burst, daily budget and concurrency", () => {
  let now = 0;
  const l = createLimiter({ perWindow: 2, actionsPerWindow: 3, perDay: 10, dailyTokens: 100, maxConcurrent: 1, now: () => now });
  const a = l.admit("1.1.1.1", "message");
  assert.ok(a.ok);
  assert.equal((l.admit("2.2.2.2", "message") as { reason: string }).reason, "busy");
  if (a.ok) a.release();
  const b = l.admit("1.1.1.1", "message");
  if (b.ok) b.release();
  assert.equal((l.admit("1.1.1.1", "message") as { reason: string }).reason, "burst");
  now += 11 * 60_000;
  l.addTokens(150);
  assert.equal((l.admit("1.1.1.1", "message") as { reason: string }).reason, "budget");
  assert.ok(l.admit("1.1.1.1", "action").ok);
  assert.ok(l.admit("1.1.1.1", "emergency").ok);
});

test("personal data is masked in logged questions", () => {
  assert.equal(maskPersonal("mail me at a.b@c.com or +65 9123 4567, unit 12"), "mail me at [email] or [number], unit 12");
});
