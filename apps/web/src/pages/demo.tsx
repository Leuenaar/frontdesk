/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/pages/demo.tsx
 * TUJUAN  : Website bisnis demo (alamat /demo/<slug>): dibuat otomatis dari
 *           config dan file pengetahuan bisnis itu (layanan, harga, biaya
 *           tambahan, masalah umum, FAQ). Widget dipasang di pojok, persis
 *           seperti di website klien. Sumber jawaban widget menunjuk ke
 *           bagian halaman ini.
 * BAGIAN  : 1 Bentuk data  2 Pita demo di atas  3 Isi website  4 Memuat
 * KALAU DIMINTA MENGUBAH
 *   - Teks pita demo: BAGIAN 2
 *   - Urutan bagian website: BAGIAN 3
 * ========================================================================== */
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { LText } from "@frontdesk/core/types";
import type { PublicConfig } from "../widget/api";
import { mountWidget } from "../widget/mount";
import { TradeArt } from "./art";
import "./pages.css";

// ===== BAGIAN 1: Data shape =====
interface SiteData {
  config: PublicConfig;
  pages: Array<{ id: string; title: string; sections: Array<{ id: string; heading: string; body: string }> }>;
  prices: Record<string, Array<{ id: string; name: string; description: string; price: string; popular: boolean }>>;
  issues: Record<string, Array<{ id: string; label: string; likely: string }>>;
  surcharges: Array<{ label: LText; kind: "flat" | "per_unit" | "percent"; amount: number }>;
  tax: { label: string; rate: number; included: boolean };
  areas: Array<{ id: string; label: LText }>;
}
interface DemoTenant {
  slug: string;
  name: string;
  vertical: string;
}

const slug = window.location.pathname.split("/").filter(Boolean)[1] ?? "aircon";
const openChat = (flow?: "price" | "problem") => window.dispatchEvent(new CustomEvent("frontdesk:open", { detail: { tenant: slug, flow } }));
const DAYS: Array<[keyof PublicConfig["hours"], string]> = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
];

// ===== BAGIAN 2: Demo strip =====
function DemoBar({ current }: { current: string }) {
  const [list, setList] = useState<DemoTenant[]>([]);
  useEffect(() => {
    fetch("/api/tenants")
      .then((r) => r.json())
      .then(setList)
      .catch(() => setList([]));
  }, []);
  return (
    <div class="demobar">
      <p>
        <strong>Demo website by Leuenaar Labs.</strong> Prices and policies are examples and no technician will come. The chat in the corner is Frontdesk, working the way it would on your site.
      </p>
      <nav class="demobar__nav" aria-label="Demo businesses">
        {list.map((t) => (
          <a key={t.slug} href={`/demo/${t.slug}`} aria-current={t.slug === current ? "page" : undefined}>
            {t.vertical[0]!.toUpperCase() + t.vertical.slice(1)}
          </a>
        ))}
        <a href={`/admin?tenant=${current}`}>Owner dashboard</a>
        <a href="/">About Frontdesk</a>
      </nav>
    </div>
  );
}

// ===== BAGIAN 3: Site content =====
function Body({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </>
  );
}

function Site({ d }: { d: SiteData }) {
  const c = d.config;
  const style = { "--b": c.brand.color, "--bi": c.brand.ink } as Record<string, string>;
  const prices = d.prices.en ?? [];
  const issues = d.issues.en ?? [];
  const faq = d.pages.find((p) => p.id === "faq");
  const about = d.pages.find((p) => p.id === "about");
  const money = (n: number) => (Number.isInteger(n) ? `${c.locale.currencySymbol}${n}` : `${c.locale.currencySymbol}${n.toFixed(2)}`);
  const taxLine = d.tax.rate ? `${d.tax.included ? "All prices include" : "Prices are before"} ${Math.round(d.tax.rate * 1000) / 10}% ${d.tax.label}.` : "";

  return (
    <div class="site" style={style}>
      <header class="site__head">
        <a class="site__brand" href={`/demo/${c.slug}`}>
          <span class="site__mark">{c.brand.initials}</span>
          {c.name}
        </a>
        <nav class="site__nav">
          <a href="#prices">Prices</a>
          {issues.length > 0 && <a href="#problems">Problems</a>}
          {faq && <a href="#faq">FAQ</a>}
          {about && <a href="#about">About</a>}
        </nav>
      </header>

      <section class="site__hero">
        <div class="site__hero-copy">
        <h1>{c.brand.tagline.en}</h1>
        <p>
          {c.contact.area.en}. {c.replyPromise.en}
        </p>
        <div class="site__cta">
          <button type="button" class="sbtn sbtn--brand" onClick={() => openChat("price")}>
            Get a price in 30 seconds
          </button>
          {issues.length > 0 && (
            <button type="button" class="sbtn" onClick={() => openChat("problem")}>
              Something's not working
            </button>
          )}
        </div>
        {c.trust.length > 0 && (
          <ul class="site__trust">
            {c.trust.map((t) => (
              <li key={t.en}>{t.en}</li>
            ))}
          </ul>
        )}
        </div>
        <div class="site__art" aria-hidden="true">
          <TradeArt vertical={c.vertical} />
        </div>
      </section>

      <section class="site__sec" id="prices">
        <h2>Services and prices</h2>
        <table class="ptable">
          <tbody>
            {prices.map((p) => (
              <tr key={p.id}>
                <th scope="row">
                  {p.name}
                  <span>{p.description}</span>
                </th>
                <td>{p.price}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.surcharges.length > 0 && (
          <p class="site__small">
            Surcharges: {d.surcharges.map((s) => `${s.label.en} ${s.kind === "percent" ? `+${s.amount}%` : `+${money(s.amount)}`}`).join("; ")}.
          </p>
        )}
        {taxLine && <p class="site__small">{taxLine}</p>}
      </section>

      {issues.length > 0 && (
        <section class="site__sec" id="problems">
          <h2>Common problems</h2>
          <dl class="issues">
            {issues.map((i) => (
              <div key={i.id}>
                <dt>{i.label}</dt>
                <dd>{i.likely.charAt(0).toUpperCase() + i.likely.slice(1)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {faq && (
        <section class="site__sec" id="faq">
          <h2>Frequently asked questions</h2>
          {faq.sections.map((s) => (
            <details key={s.id} id={s.id} open={window.location.hash === `#${s.id}`}>
              <summary>{s.heading}</summary>
              <Body text={s.body} />
            </details>
          ))}
        </section>
      )}

      {about && (
        <section class="site__sec" id="about">
          <h2>{about.title}</h2>
          <div class="about">
            {about.sections.map((s) => (
              <article key={s.id} id={s.id}>
                <h3>{s.heading}</h3>
                <Body text={s.body} />
              </article>
            ))}
          </div>
        </section>
      )}

      <footer class="site__foot">
        <div class="site__reach">
          <strong>{c.name}</strong>
          <p>{c.contact.area.en}</p>
          <p>
            WhatsApp and phone: <a href={`https://wa.me/${c.contact.whatsapp}`} target="_blank" rel="noopener">{c.contact.phone}</a>
          </p>
          {c.contact.email && (
            <p>
              Email: <a href={`mailto:${c.contact.email}`}>{c.contact.email}</a>
            </p>
          )}
          <p class="site__small">This demo is run by Leuenaar (Harva Heru) at Leuenaar Labs. The contact details are placeholders, so messages reach no one.</p>
        </div>
        <table class="hours">
          <tbody>
            {DAYS.map(([k, name]) => (
              <tr key={k}>
                <th scope="row">{name}</th>
                <td>{c.hours[k].length ? c.hours[k].map(([a, b]) => `${a} to ${b}`).join(", ") : "Closed"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </footer>
    </div>
  );
}

// ===== BAGIAN 4: Loading =====
function Page() {
  const [d, setD] = useState<SiteData>();
  const [error, setError] = useState(false);
  useEffect(() => {
    fetch(`/api/t/${encodeURIComponent(slug)}/site`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: SiteData) => {
        setD(data);
        document.title = `${data.config.name} (demo)`;
        void mountWidget({ tenant: slug });
        // Opened from a source link: show the section.
        if (window.location.hash) setTimeout(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView(), 50);
      })
      .catch(() => setError(true));
  }, []);
  return (
    <>
      <DemoBar current={slug} />
      {error && <p class="site__error">This demo business does not exist. <a href="/">Back to Frontdesk</a></p>}
      {d && <Site d={d} />}
    </>
  );
}

render(<Page />, document.getElementById("app")!);
