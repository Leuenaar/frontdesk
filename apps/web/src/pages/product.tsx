/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/pages/product.tsx
 * TUJUAN  : Halaman jualan Frontdesk (alamat /) untuk pemilik bisnis jasa
 *           rumah. Ceritanya berjalan dari malam ke pagi: hero 3D blok HDB
 *           jam 23:47 (tiap jendela yang menyala = pelanggan bertanya) dengan
 *           widget ASLI di dalam HP, lalu percakapan yang diputar, alur
 *           pelanggan, kalkulator harga yang memakai mesin harga asli, pengaman,
 *           tiga demo, sisi pemilik, pemasangan, dan kontak.
 * BAGIAN  : 1 Kontak dan data  2 Alat kecil (muncul saat terlihat, salin)
 *           3 Hero 3D dan HP  4 Percakapan malam  5 Alur pelanggan
 *           6 Kalkulator harga  7 Pengaman  8 Tiga demo  9 Sisi pemilik
 *           10 Pemasangan  11 Kontak  12 Halaman
 * KALAU DIMINTA MENGUBAH
 *   - Email, WhatsApp, LinkedIn, website: BAGIAN 1 (CONTACT)
 *   - Alamat widget untuk dipasang di website klien: BAGIAN 1 (WIDGET_URL)
 *   - Teks judul utama: BAGIAN 3
 * ========================================================================== */
import { render } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { estimate, formatMoney, parseTenant, t, type PriceSelection } from "@frontdesk/core";
import aircon from "../../../../tenants/aircon/tenant.json";
import { mountWidget } from "../widget/mount";
import { TradeArt } from "./art";
import "./product.css";

// ===== BAGIAN 1: Contact and data =====
const CONTACT = {
  name: "Leuenaar (Harva Heru)",
  email: "leuenaars@gmail.com",
  whatsapp: "6285179976062",
  phone: "+62 851 7997 6062",
  linkedin: "https://www.linkedin.com/in/harvaaura",
  linkedinLabel: "linkedin.com/in/harvaaura",
  site: "https://www.leuenaar.my.id/",
  siteLabel: "leuenaar.my.id",
};
// The widget is served by the same Frontdesk server that serves this page.
const WIDGET_URL = `${typeof window !== "undefined" ? window.location.origin : "https://frontdesk.example.com"}/widget.js`;
const SNIPPET = `<script src="${WIDGET_URL}" data-tenant="aircon" defer></script>`;
const TENANT = parseTenant(aircon);

interface DemoTenant {
  slug: string;
  name: string;
  vertical: string;
  color: string;
  initials: string;
  tagline: { en: string };
}
const DEMOS: DemoTenant[] = [
  { slug: "aircon", name: "Leuenaar Labs Aircon", vertical: "aircon", color: "#0F6E8C", initials: "LA", tagline: { en: "Aircon servicing and repair across Singapore" } },
  { slug: "plumbing", name: "Leuenaar Labs Plumbing", vertical: "plumbing", color: "#1F5FBF", initials: "LP", tagline: { en: "Licensed plumbers for chokes, leaks and water heaters" } },
  { slug: "renovation", name: "Leuenaar Labs Renovation", vertical: "renovation", color: "#8A5A2B", initials: "LR", tagline: { en: "Kitchens, bathrooms and flooring for HDB, condo and landed homes" } },
];
const SAMPLE: Record<string, string[]> = {
  aircon: ["Aircon leaking at night", "3 units, chemical wash, Saturday", "S$283.40 with GST and weekend surcharge"],
  plumbing: ["Kitchen sink choked", "2 choke points, this evening", "S$180, GST included"],
  renovation: ["Vinyl flooring, 800 sq ft, condo", "S$4,185.60 ballpark with GST", "Free site visit booked"],
};

function useTenants() {
  const [list, setList] = useState<DemoTenant[]>(DEMOS);
  useEffect(() => {
    fetch("/api/tenants")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((l: DemoTenant[]) => l.length && setList(l))
      .catch(() => undefined);
  }, []);
  return list;
}

// ===== BAGIAN 2: Small tools =====
function useInView<T extends HTMLElement>(threshold = 0.35) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!("IntersectionObserver" in window)) return setSeen(true);
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, seen] as const;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch {
      setDone(false);
    }
  };
  return (
    <button type="button" class="copy" onClick={copy} aria-live="polite">
      {done ? "Copied" : label}
    </button>
  );
}

const hasWebGL = () => {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
};

// ===== BAGIAN 3: Hero with the 3D night and the live widget =====
function Clock() {
  // The story clock starts at 23:47 Singapore time and runs in real seconds.
  const [s, setS] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setS((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const total = 23 * 3600 + 47 * 60 + s;
  const hh = String(Math.floor(total / 3600) % 24).padStart(2, "0");
  const mm = String(Math.floor(total / 60) % 60).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return (
    <p class="clock" aria-label={`Singapore, ${hh}:${mm}`}>
      <span class="clock__hm">
        {hh}
        <span class="clock__colon">:</span>
        {mm}
      </span>
      <span class="clock__side">
        <span class="clock__place">Singapore</span>
        <span class="clock__s">{ss}</span>
      </span>
    </p>
  );
}

function LiveDemo({ phoneRef }: { phoneRef: { current: HTMLDivElement | null } }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    let handle: { destroy: () => void } | undefined;
    mountWidget({ tenant: "aircon", mode: "inline", target: box.current })
      .then((h) => (handle = h))
      .catch(() => setFailed(true));
    return () => handle?.destroy();
  }, []);
  return (
    <div class="phone" ref={phoneRef}>
      <div class="phone__bar" aria-hidden="true">
        <span>23:47</span>
        <span class="phone__notch" />
        <span>5G</span>
      </div>
      <div class="phone__screen" ref={box}>
        {failed && (
          <p class="phone__error">
            The live demo did not load. <a href="/demo/aircon">Open the aircon demo site</a> to try the same assistant.
          </p>
        )}
      </div>
    </div>
  );
}

function Hero() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const phone = useRef<HTMLDivElement>(null);
  const [answered, setAnswered] = useState(0);
  const [scene3d, setScene3d] = useState(true);

  useEffect(() => {
    if (!canvas.current || !hasWebGL()) {
      setScene3d(false);
      return;
    }
    let destroyed = false;
    let handle: { destroy: () => void } | undefined;
    let pingTimer = 0;
    import("./nightscene")
      .then(({ mountNightScene }) => {
        if (destroyed || !canvas.current) return;
        handle = mountNightScene(
          canvas.current,
          () => phone.current,
          () => {
            setAnswered((n) => n + 1);
            const el = phone.current;
            if (!el) return;
            el.classList.remove("phone--ping");
            void el.offsetWidth;
            el.classList.add("phone--ping");
            clearTimeout(pingTimer);
            pingTimer = window.setTimeout(() => el.classList.remove("phone--ping"), 700);
          },
        );
      })
      .catch(() => setScene3d(false));
    return () => {
      destroyed = true;
      clearTimeout(pingTimer);
      handle?.destroy();
    };
  }, []);

  return (
    <header class={`hero ${scene3d ? "" : "hero--flat"}`}>
      <canvas class="hero__scene" ref={canvas} aria-hidden="true" />
      <div class="hero__shade" aria-hidden="true" />
      <nav class="top wrap" aria-label="Main">
        <a class="brand" href="/">
          <span class="brand__mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="M4 5h16v10H9l-5 4z" fill="currentColor" />
            </svg>
          </span>
          Frontdesk
        </a>
        <div class="top__links">
          <a href="#how">How it works</a>
          <a href="#price">Try the pricing</a>
          <a href="#demos">Demos</a>
          <a href="/admin?tenant=aircon">Owner dashboard</a>
          <a class="top__cta" href="#contact">
            Get your own demo
          </a>
        </div>
      </nav>

      <div class="hero__grid wrap">
        <div class="hero__copy">
          <h1>Every enquiry gets a price and a booking, even at 11pm.</h1>
          <p class="lede">
            Frontdesk is an AI front desk for aircon, plumbing and renovation businesses. It works out the price from your own price list, books the visit and sends the job to your WhatsApp. Your team only confirms.
          </p>
          <div class="hero__actions">
            <a class="btn btn--hivis" href="#contact">
              Get a demo with your prices
            </a>
            <a class="btn btn--ghost" href="/demo/aircon">
              Open the aircon demo site
            </a>
          </div>
          <ul class="langs" aria-label="Languages the assistant speaks">
            <li lang="en">English</li>
            <li lang="zh">中文</li>
            <li lang="ms">Bahasa Melayu</li>
            <li lang="ta">தமிழ்</li>
            <li lang="id">Bahasa Indonesia</li>
          </ul>
          <p class="hero__legend">
            <span class="dot" aria-hidden="true" />
            {scene3d
              ? answered > 0
                ? `Each window that lights up is a homeowner asking after hours. ${answered} answered while you read this.`
                : "Each window that lights up is a homeowner asking after hours."
              : "Most enquiries land after hours. Frontdesk answers each one on the spot."}
          </p>
        </div>

        <div class="hero__demo">
          <Clock />
          <LiveDemo phoneRef={phone} />
          <p class="hero__caption">The real assistant, live, on a demo business with example prices.</p>
        </div>
      </div>

    </header>
  );
}

// ===== BAGIAN 4: The same enquiry, two ways =====
function Night() {
  const [ref, seen] = useInView<HTMLDivElement>(0.4);
  return (
    <section class="night">
      <div class="wrap night__grid">
        <div class="night__copy">
          <h2>Most enquiries land when nobody is at the desk.</h2>
          <p>
            Small trade teams answer WhatsApp between jobs and after dinner. A homeowner whose aircon starts dripping at night asks two or three companies at once, and the first clear answer usually wins the job.
          </p>
          <p class="cite">
            Firms that contacted a web lead within an hour were nearly seven times as likely to qualify it as firms that waited longer.{" "}
            <a href="https://hbr.org/2011/03/the-short-life-of-online-sales-leads" target="_blank" rel="noopener">
              Harvard Business Review, 2011
            </a>
          </p>
        </div>
        <div class={`thread ${seen ? "is-playing" : ""}`} ref={ref} aria-label="The same enquiry, with and without Frontdesk">
          <div class="thread__col">
            <p class="thread__head">Without Frontdesk</p>
            <p class="msg msg--in s1">
              Hi, my aircon is leaking water. How much to fix? <time>23:47</time>
            </p>
            <p class="msg msg--wait s2">
              <span class="wait__bar" aria-hidden="true" />
              10 hours 25 minutes with no reply
            </p>
            <p class="msg msg--out s5">
              Hi, thanks for your message! Which unit and how many? <time>10:12</time>
            </p>
            <p class="msg msg--lost s6">By now the customer has booked someone else.</p>
          </div>
          <div class="thread__col thread__col--good">
            <p class="thread__head">With Frontdesk</p>
            <p class="msg msg--in s1">
              Hi, my aircon is leaking water. How much to fix? <time>23:47</time>
            </p>
            <p class="msg msg--typing s2" aria-hidden="true">
              <i />
              <i />
              <i />
            </p>
            <p class="msg msg--out s3">
              Usually a blocked drain pipe. Chemical wash, 3 units, Saturday afternoon: S$283.40 including GST. <time>23:47</time>
            </p>
            <p class="msg msg--done s4">
              Booking request LA-7KQ4 sent to the team's WhatsApp <time>23:48</time>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

// ===== BAGIAN 5: What the customer does =====
function Flow() {
  return (
    <section class="wrap section" id="how">
      <h2>What your customer does, in under a minute</h2>
      <p class="section__lede">Every step below is a real screen of the assistant on the aircon demo. Buttons first, so nobody has to type; typing works too.</p>
      <ol class="flow is-in">
        <li style={{ "--i": 0 } as Record<string, number>}>
          <div class="mini mini--chips" aria-hidden="true">
            <span>Not cold enough</span>
            <span class="on">Leaking water</span>
            <span>Bad smell</span>
            <span>Strange noise</span>
          </div>
          <h3>Taps what's wrong</h3>
          <p>Leaking, not cold, smells, noisy. In English, 中文, Bahasa Melayu, தமிழ் or Bahasa Indonesia.</p>
        </li>
        <li style={{ "--i": 1 } as Record<string, number>}>
          <div class="mini mini--cause" aria-hidden="true">
            <b>Leaking water</b>
            <span>Usually a blocked drain pipe or an overflowing drain tray.</span>
            <em>Chemical wash · General servicing</em>
          </div>
          <h3>Sees the likely cause</h3>
          <p>In your words, from your config: what it usually means and which of your services fixes it.</p>
        </li>
        <li style={{ "--i": 2 } as Record<string, number>}>
          <div class="mini mini--ticket" aria-hidden="true">
            <span>Chemical wash × 3</span>
            <span>S$240</span>
            <span>Weekend visit</span>
            <span>S$20</span>
            <span>GST 9%</span>
            <span>S$23.40</span>
            <b>Total</b>
            <b>S$283.40</b>
          </div>
          <h3>Gets an itemised price</h3>
          <p>Units, weekend or evening surcharges, area, GST. Every surcharge shows before they pick it.</p>
        </li>
        <li style={{ "--i": 3 } as Record<string, number>}>
          <div class="mini mini--done" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <b>LA-7KQ4</b>
            <span>Sent to the team's WhatsApp</span>
          </div>
          <h3>Sends the booking</h3>
          <p>Name, mobile, WhatsApp or call. You get the job card on WhatsApp, Telegram, email or your CRM.</p>
        </li>
      </ol>
    </section>
  );
}

// ===== BAGIAN 6: Price calculator on the real engine =====
function nextDay(dow: number): string {
  const d = new Date();
  d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7 || 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const SERVICES = ["general_servicing", "chemical_wash", "chemical_overhaul"] as const;
const WHEN = [
  { id: "weekday", label: "A weekday" },
  { id: "saturday", label: "Saturday" },
  { id: "asap", label: "Today" },
] as const;
const SLOT = [
  { id: "morning", label: "Morning" },
  { id: "afternoon", label: "Afternoon" },
  { id: "evening", label: "Evening" },
] as const;

function Pricing() {
  const [service, setService] = useState<(typeof SERVICES)[number]>("chemical_wash");
  const [qty, setQty] = useState(3);
  const [when, setWhen] = useState<(typeof WHEN)[number]["id"]>("saturday");
  const [slot, setSlot] = useState<(typeof SLOT)[number]["id"]>("afternoon");
  const [area, setArea] = useState("east");
  const svc = TENANT.services.find((s) => s.id === service)!;
  const max = Math.min(svc.quantity?.max ?? 8, 8);

  const est = useMemo(() => {
    const timing: PriceSelection["timing"] =
      when === "asap" ? { when: "asap", slot } : { when: "date", date: nextDay(when === "saturday" ? 6 : 2), slot };
    return estimate(TENANT, { serviceId: service, qty: Math.min(qty, max), timing, areaId: area }, "en");
  }, [service, qty, when, slot, area, max]);

  const tiers = svc.pricing.type === "per_unit" ? svc.pricing.tiers : [];
  const activeTier = tiers.reduce((acc, t, i) => (qty >= t.from ? i : acc), 0);
  const fmt = (c: number) => formatMoney(c, est.symbol);

  return (
    <section class="pricing" id="price">
      <div class="wrap pricing__grid">
        <div class="pricing__copy">
          <h2>Change the job and watch the price</h2>
          <p>
            This calculator runs the same price engine the assistant uses, on the aircon demo's price list. The AI never types a number: it only works out what the customer wants, and code does the sums in cents.
          </p>
          <figure class="config" aria-label="The price list in the config">
            <figcaption>The price list in the config. Change a number and every estimate and answer follows.</figcaption>
            <pre>
              <code>
                <span class="ln">
                  <span class="k">"id"</span>: <span class="s">"{svc.id}"</span>,
                </span>
                <span class="ln">
                  <span class="k">"pricing"</span>: {"{"} <span class="k">"type"</span>: <span class="s">"per_unit"</span>, <span class="k">"tiers"</span>: [
                </span>
                {tiers.map((t, i) => (
                  <span key={t.from} class={`ln ln--in ${i === activeTier ? "hl" : ""}`}>
                    {"{"} <span class="k">"from"</span>: <span class="n">{t.from}</span>, <span class="k">"price"</span>: <span class="n">{t.price}</span> {"}"}
                    {i < tiers.length - 1 ? "," : ""}
                  </span>
                ))}
                <span class="ln">]{"}"}</span>
              </code>
            </pre>
          </figure>
        </div>

        <div class="calc">
          <fieldset class="calc__row">
            <legend>Service</legend>
            <div class="seg">
              {SERVICES.map((id) => {
                const s = TENANT.services.find((x) => x.id === id)!;
                return (
                  <button key={id} type="button" aria-pressed={service === id} onClick={() => setService(id)}>
                    {s.name.en}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset class="calc__row">
            <legend>Aircon units</legend>
            <div class="stepper">
              <button type="button" aria-label="One unit fewer" disabled={qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))}>
                −
              </button>
              <output aria-live="polite">{qty}</output>
              <button type="button" aria-label="One unit more" disabled={qty >= max} onClick={() => setQty((q) => Math.min(max, q + 1))}>
                +
              </button>
            </div>
          </fieldset>

          <div class="calc__pair">
            <fieldset class="calc__row">
              <legend>Day</legend>
              <div class="seg">
                {WHEN.map((w) => (
                  <button key={w.id} type="button" aria-pressed={when === w.id} onClick={() => setWhen(w.id)}>
                    {w.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset class="calc__row">
              <legend>Time</legend>
              <div class="seg">
                {SLOT.map((s) => (
                  <button key={s.id} type="button" aria-pressed={slot === s.id} onClick={() => setSlot(s.id)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>

          <fieldset class="calc__row">
            <legend>Area</legend>
            <div class="seg seg--wrap">
              {TENANT.areas.map((a) => (
                <button key={a.id} type="button" aria-pressed={area === a.id} onClick={() => setArea(a.id)}>
                  {a.label.en}
                </button>
              ))}
            </div>
          </fieldset>

          <div class="receipt" aria-live="polite">
            {est.lines.map((l) => (
              <div class={`receipt__line ${l.kind === "modifier" ? "is-mod" : ""}`} key={l.label}>
                <span>
                  {l.label}
                  {l.detail && <small>{l.detail}</small>}
                </span>
                <span>{fmt(l.amount)}</span>
              </div>
            ))}
            {est.tax && (
              <div class="receipt__line">
                <span>
                  {est.tax.label} {Math.round(est.tax.rate * 100)}%
                </span>
                <span>{fmt(est.tax.amount)}</span>
              </div>
            )}
            <div class="receipt__total">
              <span>Estimate</span>
              <strong key={est.total}>{fmt(est.total)}</strong>
            </div>
            {est.duration && <p class="receipt__note">{est.duration}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

// ===== BAGIAN 7: Three moments where chatbots usually go wrong =====
/** Built from the real config and texts, so the page shows what the assistant really says. */
function proofData() {
  const name = TENANT.name;
  const wash = TENANT.services.find((x) => x.id === "chemical_wash")!;
  const tiers = wash.pricing.type === "per_unit" ? wash.pricing.tiers : [];
  const sym = TENANT.locale.currencySymbol;
  const priceLine = tiers
    .map((tier, i) => {
      const next = tiers[i + 1];
      const range = next ? `for ${tier.from} to ${next.from - 1} units` : `from ${tier.from} units`;
      return `${formatMoney(Math.round(tier.price * 100), sym)} per unit ${range}`;
    })
    .join(", or ");
  const sos = TENANT.emergencies[0]!;
  return {
    price: `A chemical wash is ${priceLine}, before ${Math.round(TENANT.tax.rate * 100)}% ${TENANT.tax.label}.`,
    notFound: t("en", "not_found", { business: name }),
    sosTitle: sos.title.en,
    sosStep: sos.steps[0]!.en,
    sosCall: `${t("en", "emergency_call", { label: sos.contacts[0]!.label.en })} ${sos.contacts[0]!.phone}`,
  };
}

function Proof() {
  const d = proofData();
  return (
    <section class="paper">
      <div class="wrap section">
        <h2>Three moments where chatbots usually go wrong</h2>
        <p class="section__lede">Replies from the aircon demo. The wording of AI answers varies a little; the numbers, the refusals and the safety steps do not.</p>
        <div class="proof">
          <figure class="proof__case">
            <figcaption>
              <b>Asked for a price</b> It quotes the price list, never a number it made up.
            </figcaption>
            <p class="pmsg pmsg--in">How much is a chemical wash?</p>
            <p class="pmsg pmsg--out">{d.price}</p>
            <p class="pmsg__src">Source: Price list, Chemical wash</p>
          </figure>
          <figure class="proof__case">
            <figcaption>
              <b>Asked something it doesn't know</b> It says so and hands over, instead of guessing.
            </figcaption>
            <p class="pmsg pmsg--in">Do you deliver spare parts by drone?</p>
            <p class="pmsg pmsg--out">{d.notFound}</p>
            <p class="pmsg__btn">Open WhatsApp</p>
          </figure>
          <figure class="proof__case proof__case--sos">
            <figcaption>
              <b>Told about danger</b> Safety steps and the emergency number come before any sales talk.
            </figcaption>
            <p class="pmsg pmsg--in">there are sparks coming from my aircon</p>
            <div class="pmsg pmsg--sos">
              <b>{d.sosTitle}</b>
              <span>1. {d.sosStep}</span>
              <span class="pmsg__call">{d.sosCall}</span>
            </div>
          </figure>
        </div>
        <p class="proof__also">
          It also says it is an AI from the first message, keeps a customer's details only for the days you choose and only after a consent tick, and stops at a daily
          spending cap so nobody can run up your AI bill.
        </p>
      </div>
    </section>
  );
}

// ===== BAGIAN 8: One engine, three demos =====
function Demos() {
  const tenants = useTenants();
  return (
    <section class="wrap section" id="demos">
      <h2>The same engine runs every business on this page</h2>
      <p class="section__lede">The same assistant runs three demo businesses. Each has its own services, prices, surcharges, opening hours, colours and FAQ; nothing else changes. Open one and use the chat in the corner.</p>
      <div class="demos">
        {tenants.map((t) => (
          <a key={t.slug} class="demo" href={`/demo/${t.slug}`} style={{ "--c": t.color } as Record<string, string>}>
            <span class="demo__art">
              <TradeArt vertical={t.vertical} />
            </span>
            <span class="demo__head">
              <span class="demo__mark">{t.initials}</span>
              <span class="demo__name">{t.name}</span>
            </span>
            <span class="demo__tag">{t.tagline.en}</span>
            <ul class="demo__sample">
              {(SAMPLE[t.vertical] ?? []).map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <span class="demo__go">Open the {t.vertical} demo</span>
          </a>
        ))}
      </div>
    </section>
  );
}

// ===== BAGIAN 9: The owner's side =====
function Owner() {
  return (
    <section class="paper">
      <div class="wrap section owner">
        <div>
          <h2>Your side: a short list of ready jobs</h2>
          <p>
            Each request arrives as a job card with the problem, service, units, day, area and the estimate the customer already saw. The dashboard shows how many came in after hours, what they are worth, and the questions your website could not answer, so you know what to add.
          </p>
          <ul class="channels" aria-label="Where job cards can go">
            <li>WhatsApp</li>
            <li>Telegram</li>
            <li>Email</li>
            <li>CRM or n8n webhook</li>
          </ul>
          <a class="btn btn--primary" href="/admin?tenant=aircon">
            Open the demo dashboard
          </a>
        </div>
        <div class="notif is-in">
          <p class="notif__toast" aria-hidden="true">
            <span class="notif__app">Telegram</span> New booking request LA-7KQ4 · S$283.40
          </p>
          <div class="card-job" aria-label="Example job card">
            <p class="card-job__head">
              New booking request LA-7KQ4 <span>after hours</span>
            </p>
            <dl>
              <div>
                <dt>Problem</dt>
                <dd>Leaking water</dd>
              </div>
              <div>
                <dt>Service</dt>
                <dd>Chemical wash × 3 units</dd>
              </div>
              <div>
                <dt>When</dt>
                <dd>Saturday, afternoon</dd>
              </div>
              <div>
                <dt>Where</dt>
                <dd>East</dd>
              </div>
              <div>
                <dt>Estimate</dt>
                <dd>S$283.40</dd>
              </div>
              <div>
                <dt>Contact</dt>
                <dd>Prefers WhatsApp</dd>
              </div>
            </dl>
            <p class="card-job__actions" aria-hidden="true">
              <span>Confirm slot</span>
              <span>Call back</span>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

// ===== BAGIAN 10: Setup and upkeep =====
function Setup() {
  return (
    <section class="wrap section">
      <h2>Live on your website in a few days</h2>
      <ol class="setup">
        <li>
          <h3>Send your price list and FAQ</h3>
          <p>A photo of the price sheet is fine. I turn it into the config and write the answers from your own words.</p>
        </li>
        <li>
          <h3>Check it on a private link</h3>
          <p>You try every flow, in every language you serve, before any customer sees it.</p>
        </li>
        <li>
          <h3>Paste one line on your site</h3>
          <p>Works on WordPress, Wix, Webflow or plain HTML. This is the exact line the aircon demo uses; yours carries your business name instead of "aircon".</p>
          <div class="snippet">
            <code>{SNIPPET}</code>
            <CopyButton text={SNIPPET} label="Copy" />
          </div>
        </li>
      </ol>
      <p class="upkeep">After launch I look after it: price changes, new services, seasonal surcharges, and a monthly note on the questions customers asked that your site does not answer yet.</p>
    </section>
  );
}

// ===== BAGIAN 11: Contact =====
function Contact() {
  const subject = encodeURIComponent("Frontdesk for my business");
  const wa = `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent("Hi Harva, I saw Frontdesk and would like a demo with my prices.")}`;
  return (
    <footer class="contact" id="contact">
      <div class="wrap contact__grid">
        <div class="contact__lead">
          <h2>Want to see it with your prices?</h2>
          <p>Send your website link. I reply with a private demo running your own services and price list, free to try for 7 days.</p>
          <div class="hero__actions">
            <a class="btn btn--hivis" href={`mailto:${CONTACT.email}?subject=${subject}`}>
              Email me
            </a>
            <a class="btn btn--ghost" href={wa} target="_blank" rel="noopener">
              WhatsApp me
            </a>
          </div>
        </div>
        <dl class="reach">
          <div>
            <dt>Email</dt>
            <dd>
              <a href={`mailto:${CONTACT.email}?subject=${subject}`}>{CONTACT.email}</a>
              <CopyButton text={CONTACT.email} label="Copy" />
            </dd>
          </div>
          <div>
            <dt>WhatsApp</dt>
            <dd>
              <a href={wa} target="_blank" rel="noopener">
                {CONTACT.phone}
              </a>
              <CopyButton text={CONTACT.phone} label="Copy" />
            </dd>
          </div>
          <div>
            <dt>LinkedIn</dt>
            <dd>
              <a href={CONTACT.linkedin} target="_blank" rel="noopener">
                {CONTACT.linkedinLabel}
              </a>
            </dd>
          </div>
          <div>
            <dt>Portfolio</dt>
            <dd>
              <a href={CONTACT.site} target="_blank" rel="noopener">
                {CONTACT.siteLabel}
              </a>
            </dd>
          </div>
        </dl>
      </div>
      <div class="wrap colophon">
        <p>
          Frontdesk is made by {CONTACT.name} at Leuenaar Labs, Jakarta (GMT+7). I design the system and direct AI tools to build it, then test every flow myself. Language understanding runs on Anthropic's Claude; prices, bookings and safety texts are fixed code, not AI.
        </p>
      </div>
    </footer>
  );
}

// ===== BAGIAN 12: Page =====
function Page() {
  return (
    <>
      <Hero />
      <main>
        <Night />
        <Flow />
        <Pricing />
        <Proof />
        <Demos />
        <Owner />
        <Setup />
      </main>
      <Contact />
    </>
  );
}

render(<Page />, document.getElementById("app")!);
