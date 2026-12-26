/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/pages/admin.tsx
 * TUJUAN  : Dashboard pemilik bisnis (alamat /admin?tenant=<slug>):
 *           laporan singkat (jumlah permintaan, nilai estimasi, di luar jam
 *           kerja), daftar job dengan status yang bisa diubah, grafik 14
 *           hari, layanan, bahasa, dan pertanyaan yang belum bisa dijawab
 *           website. Bisnis asli butuh kunci; bisnis demo terbuka dengan
 *           kontak disamarkan.
 * BAGIAN  : 1 Bentuk data  2 Kunci dashboard  3 Laporan singkat
 *           4 Daftar job  5 Grafik dan daftar samping  6 Halaman
 *           7 Contoh data demo (tampil hanya di dashboard demo yang belum
 *             punya booking asli, diberi label jelas "Sample data")
 * KALAU DIMINTA MENGUBAH
 *   - Kolom tabel job: BAGIAN 4
 *   - Nama status job: BAGIAN 4 (STATUS_LABEL)
 * ========================================================================== */
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import "./pages.css";

// ===== BAGIAN 1: Data shape =====
interface Job {
  ref: string;
  createdAt: string;
  status: "new" | "contacted" | "booked" | "done" | "lost";
  afterHours: boolean;
  lang: string;
  serviceName: string;
  summary?: string[];
  estimateTotal: number;
  estimateKind: "exact" | "from" | "inspection";
  intake: { qty?: number; date?: string; when?: string; slot?: string; area?: string };
  contact: { name: string; phone: string; email?: string; preferred: "whatsapp" | "call"; note?: string };
  notify: Record<string, string>;
}
interface Overview {
  symbol: string;
  counts: { today: number; week: number; month: number };
  pipeline: number;
  afterHours: { count: number; share: number };
  won: number;
  services: Array<{ name: string; count: number; total: number }>;
  languages: Array<{ lang: string; count: number }>;
  daily: Array<{ date: string; count: number }>;
  unanswered: Array<{ question: string; count: number; last: string; reason: string }>;
}
interface Data {
  sample?: boolean;
  access: "full" | "demo";
  tenant: { slug: string; name: string; demo: boolean; brand: { color: string; initials: string }; retentionDays: number };
  overview: Overview;
  jobs: Job[];
}

const params = new URLSearchParams(window.location.search);
const slug = params.get("tenant") ?? "aircon";
const KEY = `frontdesk-admin:${slug}`;
const LANG_NAME: Record<string, string> = { en: "English", zh: "中文", ms: "Melayu", ta: "தமிழ்", id: "Indonesia" };
const STATUS_LABEL: Record<Job["status"], string> = { new: "New", contacted: "Contacted", booked: "Booked", done: "Done", lost: "Lost" };
const money = (cents: number, symbol: string) => `${symbol}${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const ago = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

// ===== BAGIAN 2: Dashboard key =====
function readKey(): string {
  try {
    return sessionStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

async function fetchData(key: string): Promise<Data | "denied"> {
  const res = await fetch(`/api/t/${encodeURIComponent(slug)}/admin/overview`, { headers: key ? { authorization: `Bearer ${key}` } : {} });
  if (res.status === 401) return "denied";
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

function KeyForm({ onKey }: { onKey: (k: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <form
      class="keyform"
      onSubmit={(e) => {
        e.preventDefault();
        onKey(value.trim());
      }}
    >
      <h1>Owner dashboard</h1>
      <p>Enter the dashboard key for this business. It is in your server's .env file.</p>
      <label>
        Dashboard key
        <input type="password" autoComplete="current-password" value={value} onInput={(e) => setValue((e.target as HTMLInputElement).value)} />
      </label>
      <button class="btn btn--primary" type="submit" disabled={!value.trim()}>
        Open dashboard
      </button>
    </form>
  );
}

// ===== BAGIAN 3: Short report =====
function Report({ o }: { o: Overview }) {
  const items = [
    { value: String(o.counts.today), label: "requests today" },
    { value: String(o.counts.week), label: "in the last 7 days" },
    { value: money(o.pipeline, o.symbol), label: "estimated value, 30 days" },
    { value: `${o.afterHours.count}`, label: `after hours (${Math.round(o.afterHours.share * 100)}%)` },
    { value: String(o.won), label: "booked or done" },
  ];
  return (
    <section class="report" aria-label="Last 30 days">
      {items.map((i) => (
        <div key={i.label}>
          <strong>{i.value}</strong>
          <span>{i.label}</span>
        </div>
      ))}
    </section>
  );
}

// ===== BAGIAN 4: Jobs =====
function Jobs({ data, onStatus }: { data: Data; onStatus: (ref: string, s: Job["status"]) => void }) {
  const o = data.overview;
  if (!data.jobs.length) {
    return (
      <div class="empty">
        <p>No booking requests yet.</p>
        <p>
          Open the <a href={`/demo/${slug}`}>demo website</a>, book a visit in the chat, then come back: it appears here within a second.
        </p>
      </div>
    );
  }
  return (
    <div class="jobs" role="table" aria-label="Booking requests">
      {data.jobs.map((j) => (
        <article key={j.ref} class={`job job--${j.status}`} role="row">
          <div class="job__main">
            <p class="job__title">
              <strong>{j.serviceName}</strong>
              {j.intake.qty ? ` × ${j.intake.qty}` : ""}
              {j.afterHours && <span class="pill pill--night">after hours</span>}
            </p>
            <p class="job__meta">
              {j.ref}, received {ago(j.createdAt)}
            </p>
            <p class="job__meta">{(j.summary ?? []).filter((x) => !x.startsWith("Service:")).join("; ")}</p>
            <p class="job__contact">
              {j.contact.name}, {j.contact.phone} ({j.contact.preferred === "whatsapp" ? "WhatsApp" : "call"}), {LANG_NAME[j.lang] ?? j.lang}
            </p>
          </div>
          <p class="job__value">
            {j.estimateTotal === 0 ? "Free" : `${j.estimateKind === "exact" ? "" : "from "}${money(j.estimateTotal, o.symbol)}`}
          </p>
          <label class="job__status">
            <span class="sr">Status of {j.ref}</span>
            <select value={j.status} onChange={(e) => onStatus(j.ref, (e.target as HTMLSelectElement).value as Job["status"])}>
              {Object.entries(STATUS_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </article>
      ))}
    </div>
  );
}

// ===== BAGIAN 5: Chart and side lists =====
function Chart({ o }: { o: Overview }) {
  const max = Math.max(1, ...o.daily.map((d) => d.count));
  const w = 14 * 22;
  return (
    <figure class="chart">
      <figcaption>Requests per day, last 14 days</figcaption>
      <svg viewBox={`0 0 ${w} 96`} role="img" aria-label={o.daily.map((d) => `${d.date}: ${d.count}`).join(", ")}>
        <line x1="0" x2={w} y1="80" y2="80" class="chart__base" />
        {o.daily.map((d, i) => {
          const h = Math.round((d.count / max) * 60);
          return (
            <g key={d.date}>
              <rect x={i * 22 + 4} y={80 - h} width="14" height={Math.max(h, d.count ? 2 : 0)} rx="3" class="chart__bar" />
              {d.count > 0 && (
                <text x={i * 22 + 11} y={74 - h} text-anchor="middle" class="chart__num">
                  {d.count}
                </text>
              )}
              {(i === 0 || i === 13) && (
                <text x={i * 22 + 11} y="94" text-anchor="middle" class="chart__day">
                  {d.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function Side({ o }: { o: Overview }) {
  return (
    <aside class="side">
      <Chart o={o} />
      <section>
        <h2>Services requested</h2>
        {o.services.length ? (
          <ul class="bars">
            {o.services.map((s) => (
              <li key={s.name}>
                <span>{s.name}</span>
                <span>
                  {s.count}, {money(s.total, o.symbol)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p class="muted">None yet.</p>
        )}
      </section>
      <section>
        <h2>Customer languages</h2>
        <p class="muted">{o.languages.length ? o.languages.map((l) => `${LANG_NAME[l.lang] ?? l.lang} ${l.count}`).join(", ") : "None yet."}</p>
      </section>
      <section>
        <h2>Questions your website could not answer</h2>
        {o.unanswered.length ? (
          <ul class="unanswered">
            {o.unanswered.map((u) => (
              <li key={u.question}>
                <span>{u.question}</span>
                <span class="muted">
                  {u.count > 1 ? `${u.count} times, ` : ""}
                  {ago(u.last)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p class="muted">Nothing yet. When a customer asks something your pages don't cover, it shows up here so you can add the answer.</p>
        )}
      </section>
    </aside>
  );
}

// ===== BAGIAN 7: Sample data for an empty demo dashboard =====
// A demo business deletes its requests after a day, so a visitor often finds it empty.
// These example requests (clearly labelled on the page) show what an owner would see.
type SampleJob = [service: string, qty: number, cents: number, kind: Job["estimateKind"], hoursAgo: number, afterHours: boolean, lang: string, status: Job["status"], details: string, initial: string, last2: string];
const SAMPLES: Record<string, { jobs: SampleJob[]; questions: Array<[string, number, number]> }> = {
  aircon: {
    jobs: [
      ["Chemical wash", 3, 28340, "exact", 0.4, true, "en", "new", "Problem: Leaking water; When: Saturday, afternoon; Area: East", "S", "21"],
      ["General servicing", 2, 12535, "exact", 9, false, "zh", "contacted", "Problem: Not cold enough; When: Tomorrow, evening; Area: North", "L", "07"],
      ["Repair visit", 1, 6540, "inspection", 20, true, "ms", "booked", "Problem: Strange noise; When: This week; Area: West", "N", "58"],
      ["Chemical overhaul", 1, 19620, "exact", 29, false, "en", "booked", "Problem: Bad smell; When: Saturday, morning; Area: Central", "R", "33"],
      ["General servicing", 5, 19075, "exact", 50, true, "en", "done", "When: A weekday, morning; Area: East", "J", "90"],
      ["Gas top-up", 1, 7630, "from", 74, true, "id", "contacted", "Problem: Not cold enough; When: This week; Area: North", "D", "14"],
      ["Chemical wash", 1, 11990, "exact", 98, false, "ta", "lost", "Problem: Leaking water; When: A weekday, afternoon; Area: West", "K", "62"],
      ["Chemical wash", 4, 36515, "exact", 146, true, "en", "done", "When: A weekday, evening; Area: Central", "M", "45"],
      ["New aircon installation", 1, 42510, "from", 194, false, "en", "contacted", "When: Next week; Area: CBD or Sentosa", "A", "86"],
      ["General servicing", 3, 16350, "exact", 266, true, "zh", "done", "When: Today, afternoon; Area: North", "W", "29"],
    ],
    questions: [
      ["Do you service Daikin VRV systems in offices?", 2, 30],
      ["Can someone come on a public holiday?", 1, 75],
      ["Do you sell new aircon units as well?", 1, 140],
    ],
  },
  plumbing: {
    jobs: [
      ["Choke clearing", 2, 18000, "exact", 0.6, true, "en", "new", "Problem: Kitchen sink choked; When: This evening", "P", "48"],
      ["Leak detection visit", 1, 8000, "inspection", 7, false, "ms", "contacted", "Problem: Ceiling leak from upstairs; When: Tomorrow, morning", "H", "11"],
      ["Tap or mixer replacement", 1, 6000, "exact", 22, true, "zh", "booked", "Problem: Tap dripping; When: Saturday, morning", "C", "73"],
      ["Toilet bowl replacement", 1, 28000, "exact", 52, false, "en", "booked", "When: A weekday, afternoon", "T", "05"],
      ["Water heater installation", 1, 15000, "from", 75, true, "en", "done", "Problem: No hot water; When: This week", "F", "39"],
      ["Choke clearing", 1, 16000, "exact", 122, true, "id", "done", "Problem: Floor trap choked; When: Today, evening", "Y", "82"],
      ["Leak detection visit", 1, 8000, "inspection", 218, false, "ta", "lost", "Problem: High water bill; When: This week", "V", "64"],
    ],
    questions: [
      ["Do you clear rainwater gutters?", 2, 26],
      ["Can you install a tap I bought myself?", 1, 96],
    ],
  },
  renovation: {
    jobs: [
      ["Vinyl flooring", 800, 418560, "exact", 0.5, true, "en", "new", "Home: Condo; Size: 800 sq ft; When: This week", "E", "17"],
      ["Bathroom makeover", 1, 741200, "exact", 26, true, "en", "contacted", "Home: HDB; When: Saturday", "G", "52"],
      ["Kitchen cabinets", 8, 366240, "exact", 51, false, "zh", "booked", "Home: HDB; Size: 8 ft; When: This week", "Z", "30"],
      ["Site visit and design consult", 1, 0, "inspection", 99, false, "ms", "booked", "Home: Landed; When: Saturday, morning", "I", "68"],
      ["Whole-home painting", 1, 119900, "from", 147, true, "en", "contacted", "Home: Condo; When: Next month", "B", "91"],
      ["Vinyl flooring", 300, 179850, "exact", 242, false, "id", "done", "Home: HDB; Size: 300 sq ft; When: This week", "O", "26"],
    ],
    questions: [
      ["Do you apply for the HDB renovation permit for me?", 3, 20],
      ["Can you hack a wall between two bedrooms?", 1, 110],
    ],
  },
};

function sampleData(base: Data): Data {
  const set = SAMPLES[base.tenant.slug] ?? SAMPLES.aircon!;
  const now = Date.now();
  const day = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore" }).format(new Date(ms));
  const jobs: Job[] = set.jobs.map(([service, qty, cents, kind, hoursAgo, afterHours, lang, status, details, initial, last2], i) => ({
    ref: `${base.tenant.brand.initials}-${["7KQ4", "3MZ8", "9TB2", "4HW6", "8RC1", "2XN5", "6PD3", "5LV9", "1GF7", "3QS2"][i % 10]}`,
    createdAt: new Date(now - hoursAgo * 3600_000).toISOString(),
    status,
    afterHours,
    lang,
    serviceName: service,
    summary: details.split("; "),
    estimateTotal: cents,
    estimateKind: kind,
    intake: kind === "exact" || qty > 1 ? { qty } : {},
    contact: { name: `${initial}•••`, phone: `•••• ${last2}`, preferred: i % 3 === 2 ? "call" : "whatsapp" },
    notify: {},
  }));
  const today = day(now);
  const within = (j: Job, days: number) => now - new Date(j.createdAt).getTime() < days * 86400_000;
  const live = jobs.filter((j) => j.status !== "lost");
  const services = new Map<string, { count: number; total: number }>();
  for (const j of live) {
    const s = services.get(j.serviceName) ?? { count: 0, total: 0 };
    s.count++;
    s.total += j.estimateTotal;
    services.set(j.serviceName, s);
  }
  const langs = new Map<string, number>();
  for (const j of jobs) langs.set(j.lang, (langs.get(j.lang) ?? 0) + 1);
  const after = jobs.filter((j) => j.afterHours).length;
  const daily = Array.from({ length: 14 }, (_, k) => {
    const d = day(now - (13 - k) * 86400_000);
    return { date: d, count: jobs.filter((j) => day(new Date(j.createdAt).getTime()) === d).length };
  });
  return {
    ...base,
    sample: true,
    jobs,
    overview: {
      ...base.overview,
      counts: { today: jobs.filter((j) => day(new Date(j.createdAt).getTime()) === today).length, week: jobs.filter((j) => within(j, 7)).length, month: jobs.length },
      pipeline: live.reduce((sum, j) => sum + j.estimateTotal, 0),
      afterHours: { count: after, share: after / jobs.length },
      won: jobs.filter((j) => j.status === "booked" || j.status === "done").length,
      services: [...services].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.count - a.count || b.total - a.total),
      languages: [...langs].map(([lang, count]) => ({ lang, count })).sort((a, b) => b.count - a.count),
      daily,
      unanswered: set.questions.map(([question, count, hoursAgo]) => ({ question, count, last: new Date(now - hoursAgo * 3600_000).toISOString(), reason: "not_in_pages" })),
    },
  };
}

// ===== BAGIAN 6: Page =====
function Page() {
  const [key, setKey] = useState(readKey());
  const [data, setData] = useState<Data>();
  const [state, setState] = useState<"loading" | "denied" | "error" | "ok">("loading");

  const load = (k: string) =>
    fetchData(k)
      .then((d) => {
        if (d === "denied") return setState("denied");
        // An empty demo dashboard shows labelled sample requests; the first real request replaces them.
        if (d.access === "demo" && d.jobs.length === 0) setData((prev) => (prev?.sample ? prev : sampleData(d)));
        else setData(d);
        setState("ok");
      })
      .catch(() => setState("error"));

  useEffect(() => {
    void load(key);
    const timer = setInterval(() => void load(key), 15_000);
    return () => clearInterval(timer);
  }, [key]);

  async function setStatus(ref: string, status: Job["status"]) {
    setData((d) => (d ? { ...d, jobs: d.jobs.map((j) => (j.ref === ref ? { ...j, status } : j)) } : d));
    if (data?.sample) return;
    await fetch(`/api/t/${encodeURIComponent(slug)}/admin/jobs/${encodeURIComponent(ref)}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ status }),
    });
    void load(key);
  }

  if (state === "denied")
    return (
      <KeyForm
        onKey={(k) => {
          try {
            sessionStorage.setItem(KEY, k);
          } catch {
            /* the key then lasts only for this page view */
          }
          setKey(k);
        }}
      />
    );
  if (state === "error") return <p class="admin__msg">Could not load the dashboard. Check that the server is running, then refresh.</p>;
  if (!data) return <p class="admin__msg">Loading…</p>;

  return (
    <div class="admin" style={{ "--b": data.tenant.brand.color } as Record<string, string>}>
      <header class="admin__head">
        <div class="admin__id">
          <span class="site__mark">{data.tenant.brand.initials}</span>
          <div>
            <h1>{data.tenant.name}</h1>
            <p class="muted">Booking requests from your website assistant, last 30 days</p>
          </div>
        </div>
        <nav>
          <a href={`/demo/${slug}`}>{data.tenant.demo ? "Demo website" : "Website"}</a>
          <a href="/">Frontdesk</a>
        </nav>
      </header>
      {data.sample && (
        <p class="admin__demo admin__demo--sample">
          <strong>Sample data.</strong> Nobody has booked through the demo chat in the last day, so this dashboard shows example requests to show what you would see. <a href={`/demo/${slug}`}>Book a visit on the demo website</a> and the real request replaces these within seconds.
        </p>
      )}
      {data.access === "demo" && !data.sample && (
        <p class="admin__demo">
          Demo dashboard: anyone can see it, so names and numbers are hidden and requests are deleted after {data.tenant.retentionDays === 1 ? "a day" : `${data.tenant.retentionDays} days`}. A real business sees full
          contact details behind its own key.
        </p>
      )}
      <Report o={data.overview} />
      <div class="admin__grid">
        <section>
          <h2 class="admin__h2">Requests</h2>
          <Jobs data={data} onStatus={setStatus} />
        </section>
        <Side o={data.overview} />
      </div>
    </div>
  );
}

render(<Page />, document.getElementById("app")!);
