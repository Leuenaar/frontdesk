/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/widget/blocks.tsx
 * TUJUAN  : Menggambar setiap jenis blok balasan: teks, pilihan, jumlah
 *           unit, tanggal, kartu estimasi (seperti tiket kerja), formulir
 *           kontak, kartu "permintaan terkirim", kartu darurat, sumber,
 *           dan tombol WhatsApp.
 * BAGIAN  : 1 Props bersama  2 Teks  3 Pilihan  4 Jumlah unit  5 Tanggal
 *           6 Estimasi  7 Formulir kontak  8 Permintaan terkirim
 *           9 Darurat  10 Sumber dan WhatsApp  11 Pemilih blok
 * KALAU DIMINTA MENGUBAH
 *   - Tampilan kartu harga: BAGIAN 6 (dan .fd-ticket di widget.css)
 *   - Kolom formulir kontak: BAGIAN 7
 * ========================================================================== */
import { t, type Lang } from "@frontdesk/core/ui";
import type { Action, Block, Choice } from "@frontdesk/core/types";
import { useState } from "preact/hooks";
import type { ContactInput } from "./api";
import { IconAlert, IconCheck, IconLink, IconMessage, IconMinus, IconPhone, IconPlus } from "./icons";

// ===== BAGIAN 1: Shared props =====
export interface BlockProps {
  lang: Lang;
  /** Only the newest reply's buttons can be used; older ones stay visible but inactive. */
  active: boolean;
  business: string;
  onAction: (action: Action, label: string) => void;
  onLink: (url: string, kind: "whatsapp" | "page" | "tel") => void;
  onContact: (c: ContactInput, honeypot: string) => Promise<string | undefined>;
  resolve: (url: string) => string;
}

// ===== BAGIAN 2: Text =====
function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </>
  );
}

// ===== BAGIAN 3: Choices =====
function ChoiceButton({ c, p, layout }: { c: Choice; p: BlockProps; layout: "grid" | "list" | "pills" }) {
  return (
    <button
      type="button"
      class={`fd-choice fd-choice--${layout} fd-tone--${c.tone ?? "default"}`}
      disabled={!p.active}
      onClick={() => p.onAction(c.action, c.label)}
    >
      <span class="fd-choice__main">
        <span class="fd-choice__label">{c.label}</span>
        {c.badge && <span class="fd-badge">{c.badge}</span>}
      </span>
      {c.hint && <span class="fd-choice__hint">{c.hint}</span>}
      {c.price && <span class="fd-choice__price">{c.price}</span>}
    </button>
  );
}

function Choices({ b, p }: { b: Extract<Block, { type: "choices" }>; p: BlockProps }) {
  return (
    <div class={`fd-choices fd-choices--${b.layout}`} role="group">
      {b.options.map((c, i) => (
        <ChoiceButton key={i} c={c} p={p} layout={b.layout} />
      ))}
    </div>
  );
}

// ===== BAGIAN 4: Quantity =====
function Qty({ b, p }: { b: Extract<Block, { type: "qty" }>; p: BlockProps }) {
  const [custom, setCustom] = useState(false);
  const [n, setN] = useState(Math.min(b.max, (b.presets[b.presets.length - 1] ?? 1) + 1));
  const step = b.max > 100 ? 50 : 1;
  const pickN = (value: number) => p.onAction({ type: "set", field: "qty", value }, `${value} ${b.unit}`);
  return (
    <div class="fd-qty">
      <p class="fd-q">{b.question}</p>
      <div class="fd-choices fd-choices--pills" role="group">
        {b.presets.map((v) => (
          <button key={v} type="button" class="fd-choice fd-choice--pills fd-choice--num" disabled={!p.active} onClick={() => pickN(v)}>
            <span class="fd-choice__label">{v}</span>
          </button>
        ))}
        {!custom && (
          <button type="button" class="fd-choice fd-choice--pills fd-tone--quiet" disabled={!p.active} onClick={() => setCustom(true)}>
            <span class="fd-choice__label">{b.moreLabel}</span>
          </button>
        )}
      </div>
      {custom && p.active && (
        <div class="fd-stepper">
          <span class="fd-stepper__label">{b.customLabel}</span>
          <div class="fd-stepper__row">
            <button type="button" class="fd-icon-btn" aria-label="-" onClick={() => setN((x) => Math.max(1, x - step))}>
              <IconMinus />
            </button>
            <input
              class="fd-stepper__input"
              type="number"
              inputMode="numeric"
              min={1}
              max={b.max}
              value={n}
              onInput={(e) => setN(Math.max(1, Math.min(b.max, Math.floor(Number((e.target as HTMLInputElement).value) || 1))))}
            />
            <button type="button" class="fd-icon-btn" aria-label="+" onClick={() => setN((x) => Math.min(b.max, x + step))}>
              <IconPlus />
            </button>
            <button type="button" class="fd-btn fd-btn--primary fd-btn--small" onClick={() => pickN(n)}>
              {n} {b.unit}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ===== BAGIAN 5: Date =====
function DatePick({ b, p }: { b: Extract<Block, { type: "date" }>; p: BlockProps }) {
  const [value, setValue] = useState(b.min);
  return (
    <div class="fd-date">
      <label class="fd-q" for="fd-date-input">
        {b.label}
      </label>
      <div class="fd-stepper__row">
        <input id="fd-date-input" class="fd-input fd-input--date" type="date" min={b.min} max={b.max} value={value} disabled={!p.active} onInput={(e) => setValue((e.target as HTMLInputElement).value)} />
        <button type="button" class="fd-btn fd-btn--primary fd-btn--small" disabled={!p.active || !value} onClick={() => p.onAction({ type: "set", field: "date", value }, value)}>
          <IconCheck />
        </button>
      </div>
    </div>
  );
}

// ===== BAGIAN 6: Estimate (a job ticket) =====
function Estimate({ b, p }: { b: Extract<Block, { type: "estimate" }>; p: BlockProps }) {
  const f = b.formatted;
  return (
    <section class="fd-ticket" aria-label={b.title}>
      <header class="fd-ticket__head">
        <span class="fd-ticket__title">{b.title}</span>
      </header>
      <dl class="fd-ticket__summary">
        {b.summary.map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      <div class="fd-ticket__lines">
        {f.lines.map((l, i) => (
          <div class="fd-line" key={i}>
            <span class="fd-line__label">
              {l.label}
              {l.detail && <span class="fd-line__detail">{l.detail}</span>}
            </span>
            <span class="fd-line__amount">{l.amount}</span>
          </div>
        ))}
        {f.tax && (
          <div class="fd-line fd-line--muted">
            <span class="fd-line__label">{f.taxLabel}</span>
            <span class="fd-line__amount">{f.tax}</span>
          </div>
        )}
      </div>
      <div class="fd-ticket__tear" aria-hidden="true" />
      <div class="fd-ticket__total">
        <span>{f.totalLabel}</span>
        <strong>{f.total}</strong>
      </div>
      {b.estimate.duration && <p class="fd-ticket__duration">{b.estimate.duration}</p>}
      <p class="fd-ticket__note">{b.estimate.note}</p>
      <p class="fd-ticket__calc">
        <IconCheck size={14} />
        {b.calcNote}
      </p>
      <div class="fd-ticket__actions">
        {b.actions.map((c, i) => (
          <button key={i} type="button" class={`fd-btn ${c.tone === "primary" ? "fd-btn--primary" : "fd-btn--ghost"}`} disabled={!p.active} onClick={() => p.onAction(c.action, c.label)}>
            {c.label}
          </button>
        ))}
      </div>
    </section>
  );
}

// ===== BAGIAN 7: Contact form =====
function Contact({ b, p }: { b: Extract<Block, { type: "contact" }>; p: BlockProps }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [preferred, setPreferred] = useState<"whatsapp" | "call">("whatsapp");
  const [consent, setConsent] = useState(false);
  const [trap, setTrap] = useState("");
  const [more, setMore] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string>();
  const L = (k: Parameters<typeof t>[1]) => t(p.lang, k);

  const fullPhone = () => {
    const digits = phone.replace(/[^\d+]/g, "");
    return digits.startsWith("+") ? digits : `${b.phonePrefix} ${digits}`;
  };

  async function submit(e: Event) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = L("err_name");
    if (phone.replace(/\D/g, "").length < 7) errs.phone = L("err_phone");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = L("err_email");
    if (!consent) errs.consent = L("err_consent");
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSending(true);
    setFailed(undefined);
    const error = await p.onContact(
      { name: name.trim(), phone: fullPhone(), ...(email.trim() ? { email: email.trim() } : {}), preferred, ...(note.trim() ? { note: note.trim() } : {}) },
      trap,
    );
    setSending(false);
    if (error) setFailed(error);
  }

  if (!p.active) return <p class="fd-muted">{b.summary}</p>;
  return (
    <form class="fd-form" onSubmit={submit} noValidate>
      <p class="fd-form__title">{b.title}</p>
      <p class="fd-form__summary">{b.summary}</p>
      <label class="fd-field">
        <span>{L("contact_name")}</span>
        <input class="fd-input" autoComplete="name" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} aria-invalid={!!errors.name} />
        {errors.name && <em class="fd-error">{errors.name}</em>}
      </label>
      <label class="fd-field">
        <span>{L("contact_phone")}</span>
        <div class="fd-phone">
          <span class="fd-phone__prefix">{b.phonePrefix}</span>
          <input class="fd-input" type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onInput={(e) => setPhone((e.target as HTMLInputElement).value)} aria-invalid={!!errors.phone} />
        </div>
        {errors.phone && <em class="fd-error">{errors.phone}</em>}
      </label>
      <fieldset class="fd-field fd-segment">
        <legend>{L("contact_pref")}</legend>
        {(["whatsapp", "call"] as const).map((v) => (
          <label key={v} class={`fd-segment__opt${preferred === v ? " is-on" : ""}`}>
            <input type="radio" name="fd-pref" value={v} checked={preferred === v} onChange={() => setPreferred(v)} />
            {v === "whatsapp" ? <IconMessage size={15} /> : <IconPhone size={15} />}
            {L(v === "whatsapp" ? "pref_whatsapp" : "pref_call")}
          </label>
        ))}
      </fieldset>
      {more ? (
        <>
          <label class="fd-field">
            <span>{L("contact_email")}</span>
            <input class="fd-input" type="email" autoComplete="email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} aria-invalid={!!errors.email} />
            {errors.email && <em class="fd-error">{errors.email}</em>}
          </label>
          <label class="fd-field">
            <span>{L("contact_note")}</span>
            <textarea class="fd-input" rows={2} maxLength={400} value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} />
          </label>
        </>
      ) : (
        <button type="button" class="fd-link-btn" onClick={() => setMore(true)}>
          + {L("contact_more")}
        </button>
      )}
      {/* People never see or fill this field; simple bots do. */}
      <input class="fd-trap" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={trap} onInput={(e) => setTrap((e.target as HTMLInputElement).value)} />
      <label class="fd-consent">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent((e.target as HTMLInputElement).checked)} aria-invalid={!!errors.consent} />
        <span>{b.consent}</span>
      </label>
      {errors.consent && <em class="fd-error">{errors.consent}</em>}
      {failed && <p class="fd-error fd-error--box">{failed}</p>}
      <button type="submit" class="fd-btn fd-btn--primary fd-btn--block" disabled={sending}>
        {sending ? L("sending") : L("submit")}
      </button>
    </form>
  );
}

// ===== BAGIAN 8: Request sent =====
function Job({ b, p }: { b: Extract<Block, { type: "job" }>; p: BlockProps }) {
  return (
    <section class="fd-ticket fd-ticket--done" aria-label={b.title}>
      <header class="fd-done">
        <span class="fd-done__mark">
          <IconCheck size={18} />
        </span>
        <span class="fd-done__title">{b.title}</span>
      </header>
      <div class="fd-ref">
        <span>{b.refLabel}</span>
        <strong>{b.ref}</strong>
      </div>
      <ul class="fd-done__summary">
        {b.summary.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      {b.demo && <p class="fd-note">{b.demo}</p>}
      {b.afterHours && <p class="fd-note">{b.afterHours}</p>}
      <p class="fd-ticket__title fd-done__next">{b.nextTitle}</p>
      <ol class="fd-steps">
        {b.next.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <a class="fd-btn fd-btn--wa fd-btn--block" href={b.whatsapp.url} target="_blank" rel="noopener" onClick={(e) => (e.preventDefault(), p.onLink(b.whatsapp.url, "whatsapp"))}>
        <IconMessage />
        {b.whatsapp.label}
      </a>
    </section>
  );
}

// ===== BAGIAN 9: Emergency =====
function Emergency({ b, p }: { b: Extract<Block, { type: "emergency" }>; p: BlockProps }) {
  return (
    <section class="fd-sos" role="alert">
      <p class="fd-sos__title">
        <IconAlert />
        {b.title}
      </p>
      <ol class="fd-steps fd-steps--sos">
        {b.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div class="fd-sos__calls">
        {b.contacts.map((c) => (
          <a key={c.phone} class="fd-btn fd-btn--sos" href={c.tel}>
            <IconPhone />
            <span>
              {t(p.lang, "emergency_call", { label: c.label })}
              <small>{c.phone}</small>
            </span>
          </a>
        ))}
      </div>
      <p class="fd-sos__after">{b.after}</p>
      {b.action && (
        <button type="button" class="fd-btn fd-btn--ghost" disabled={!p.active} onClick={() => p.onAction(b.action!.action, b.action!.label)}>
          {b.action.label}
        </button>
      )}
    </section>
  );
}

// ===== BAGIAN 10: Sources and WhatsApp =====
function Sources({ b, p }: { b: Extract<Block, { type: "sources" }>; p: BlockProps }) {
  return (
    <div class="fd-sources">
      <span class="fd-sources__label">{b.label}</span>
      {b.items.map((s) => (
        <a key={s.url} class="fd-source" href={p.resolve(s.url)} target="_blank" rel="noopener">
          <span>{s.title}</span>
          <IconLink />
        </a>
      ))}
    </div>
  );
}

function Handoff({ b, p }: { b: Extract<Block, { type: "handoff" }>; p: BlockProps }) {
  return (
    <div class="fd-handoff">
      <p>{b.text}</p>
      <a class="fd-btn fd-btn--wa" href={b.url} target="_blank" rel="noopener" onClick={(e) => (e.preventDefault(), p.onLink(b.url, "whatsapp"))}>
        <IconMessage />
        {b.label}
      </a>
    </div>
  );
}

// ===== BAGIAN 11: Picking the renderer =====
export function BlockView({ block, p }: { block: Block; p: BlockProps }) {
  switch (block.type) {
    case "text":
      return (
        <div class={`fd-text fd-text--${block.tone ?? "plain"}`}>
          <Paragraphs text={block.text} />
        </div>
      );
    case "choices":
      return <Choices b={block} p={p} />;
    case "qty":
      return <Qty b={block} p={p} />;
    case "date":
      return <DatePick b={block} p={p} />;
    case "estimate":
      return <Estimate b={block} p={p} />;
    case "contact":
      return <Contact b={block} p={p} />;
    case "job":
      return <Job b={block} p={p} />;
    case "emergency":
      return <Emergency b={block} p={p} />;
    case "sources":
      return <Sources b={block} p={p} />;
    case "handoff":
      return <Handoff b={block} p={p} />;
    case "progress":
      return null; // shown in the header
  }
}
