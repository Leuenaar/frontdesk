/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/widget/Widget.tsx
 * TUJUAN  : Widget chat lengkap: tombol peluncur, gelembung ajakan,
 *           panel chat (header dengan status tim dan progres booking,
 *           daftar pesan, kotak ketik), pilihan bahasa, menu, dan pratinjau
 *           WhatsApp untuk bisnis demo.
 * BAGIAN  : 1 Props dan teks bantu  2 Status tim (buka/tutup)
 *           3 Ingatan dan state  4 Mengirim pesan dan klik  5 Booking
 *           6 Tautan dan WhatsApp  7 Gulir otomatis dan tombol Esc
 *           8 Layar sambutan  9 Tampilan
 * KALAU DIMINTA MENGUBAH
 *   - Teks status saat menunggu ("Checking the price list…"): BAGIAN 4
 *   - Pilihan di layar sambutan: BAGIAN 8
 * ========================================================================== */
import { isOpen, nextOpening } from "@frontdesk/core/hours";
import type { Action, Block, ChatReply, Intake } from "@frontdesk/core/types";
import { LANG_NAMES, pick, t, type Lang } from "@frontdesk/core/ui";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ApiError, type Api, type ContactInput, type PublicConfig } from "./api";
import { BlockView, type BlockProps } from "./blocks";
import { IconBack, IconChat, IconClose, IconGlobe, IconMessage, IconMore, IconPhone, IconRestart, IconSend } from "./icons";
import { brandVars, clear, load, save, uid, type Msg, type Saved } from "./state";

// ===== BAGIAN 1: Props and helpers =====
export interface WidgetProps {
  api: Api;
  apiBase: string;
  config: PublicConfig;
  mode: "launcher" | "inline";
  lang?: Lang;
  startOpen?: boolean;
}

const PRICE_WORDS = /price|cost|how much|quote|\$|berapa|harga|biaya|多少|价|விலை/i;

function pickLang(config: PublicConfig, wanted?: string): Lang {
  const langs = config.locale.languages;
  if (wanted && (langs as string[]).includes(wanted)) return wanted as Lang;
  const nav = typeof navigator !== "undefined" ? navigator.language.toLowerCase().split("-")[0] : "";
  const mapped = nav === "in" ? "id" : nav;
  return (langs as string[]).includes(mapped ?? "") ? (mapped as Lang) : config.locale.defaultLang;
}

// ===== BAGIAN 2: Team status =====
function teamStatus(config: PublicConfig, lang: Lang): { online: boolean; text: string } {
  const tenant = { hours: config.hours, locale: config.locale } as Parameters<typeof isOpen>[0];
  if (isOpen(tenant)) return { online: true, text: t(lang, "team_online") };
  const next = nextOpening(tenant);
  if (!next) return { online: false, text: t(lang, "still_books") };
  const key = next.inDays === 0 ? "team_back_today" : next.inDays === 1 ? "team_back_tomorrow" : "team_back_day";
  return { online: false, text: t(lang, key, { time: next.time, day: t(lang, `day_${next.day}` as "day_0") }) };
}

export function Widget({ api, apiBase, config, mode, lang: wantedLang, startOpen }: WidgetProps) {
  // ===== BAGIAN 3: Memory and state =====
  const slug = config.slug;
  // The inline demo (product page) and the corner widget keep separate conversations.
  const storeKey = mode === "inline" ? `${slug}:inline` : slug;
  const [s, setS] = useState<Saved>(
    () =>
      load(storeKey) ?? {
        sessionId: uid(),
        lang: pickLang(config, wantedLang),
        intake: {},
        history: [],
        messages: [],
        left: 0,
        nudgeDone: false,
        open: mode === "inline" || !!startOpen,
      },
  );
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const [draft, setDraft] = useState("");
  const [menu, setMenu] = useState<"" | "lang" | "more">("");
  const [nudge, setNudge] = useState(false);
  const [preview, setPreview] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);
  const lastBot = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const open = mode === "inline" || s.open;
  const lang = s.lang;
  const L = (k: Parameters<typeof t>[1], v?: Record<string, string | number>) => t(lang, k, { business: config.name, ...v });

  useEffect(() => save(storeKey, s), [s, storeKey]);
  const update = (patch: Partial<Saved> | ((prev: Saved) => Partial<Saved>)) => setS((prev) => ({ ...prev, ...(typeof patch === "function" ? patch(prev) : patch) }));

  // The nudge bubble appears once per visit, only while the chat is closed.
  useEffect(() => {
    if (mode !== "launcher" || open || s.nudgeDone || !config.widget.nudge) return;
    const timer = setTimeout(() => setNudge(true), config.widget.nudge.delaySeconds * 1000);
    return () => clearTimeout(timer);
  }, [mode, open, s.nudgeDone]);

  const team = useMemo(() => teamStatus(config, lang), [config, lang, open]);
  const progress = useMemo(() => {
    if (!s.left) return undefined;
    for (let i = s.messages.length - 1; i >= 0; i--) {
      const m = s.messages[i]!;
      if (m.role === "bot") return m.blocks.find((b): b is Extract<Block, { type: "progress" }> => b.type === "progress");
    }
    return undefined;
  }, [s.messages, s.left]);

  // ===== BAGIAN 4: Sending messages and taps =====
  function botText(blocks: Block[]): string {
    return blocks
      .map((b) => (b.type === "text" ? b.text : b.type === "estimate" ? `${b.title}: ${b.formatted.total}` : ""))
      .filter(Boolean)
      .join("\n")
      .slice(0, 1200);
  }

  function fallbackBlocks(): Block[] {
    return [
      { type: "text", text: L("err_generic") },
      { type: "handoff", text: L("handoff"), url: `https://wa.me/${config.contact.whatsapp}?text=${encodeURIComponent(L("wa_hello"))}`, label: L("handoff_button") },
    ];
  }

  async function run(body: { message?: string; action?: Action }, echo: string | null) {
    if (pending) return;
    const userMsg: Msg[] = echo ? [{ id: uid(), role: "user", text: echo }] : [];
    const history = echo ? [...s.history, { role: "user" as const, text: echo }] : s.history;
    update((p) => ({ messages: [...p.messages, ...userMsg], history }));
    setPending(true);
    setMenu("");
    let stages: string[] = [];
    if (body.message) {
      stages = PRICE_WORDS.test(body.message) ? [L("status_reading"), L("status_prices"), L("status_estimate")] : [L("status_reading"), L("status_pages"), L("status_writing")];
    }
    let stage = 0;
    setStatus(stages[0] ?? "");
    const timer = stages.length ? setInterval(() => setStatus(stages[Math.min(++stage, stages.length - 1)]!), 1100) : undefined;
    let reply: ChatReply | undefined;
    const started = Date.now();
    try {
      reply = await api.chat({ sessionId: s.sessionId, lang, ...body, intake: s.intake, history: s.history.slice(-8) });
      // A typed message gets a short visible "working" moment, so an instant reply does not feel canned.
      if (body.message && Date.now() - started < 700) await new Promise((r) => setTimeout(r, 700 - (Date.now() - started)));
    } catch (e) {
      reply = e instanceof ApiError ? e.reply : undefined;
    } finally {
      if (timer) clearInterval(timer);
      setPending(false);
      setStatus("");
    }
    if (!reply) {
      update((p) => ({ messages: [...p.messages, { id: uid(), role: "bot", kind: "error", blocks: fallbackBlocks() }] }));
      return;
    }
    const r = reply;
    const said = botText(r.blocks);
    update((p) => ({
      messages: [...p.messages, { id: uid(), role: "bot", kind: r.kind, blocks: r.blocks }],
      intake: r.intake,
      left: r.left,
      // A reply in another supported language switches the interface to it.
      lang: (config.locale.languages as string[]).includes(r.lang) ? r.lang : p.lang,
      history: said ? [...history, { role: "assistant", text: said }] : history,
    }));
  }

  const sendText = () => {
    const text = draft.trim();
    if (!text || pending) return;
    setDraft("");
    void run({ message: text.slice(0, 500) }, text);
  };
  const act = (action: Action, label: string) => void run({ action }, action.type === "edit" ? null : label);

  // ===== BAGIAN 5: Booking =====
  async function submitContact(c: ContactInput, honeypot: string): Promise<string | undefined> {
    try {
      const res = await api.job({ sessionId: s.sessionId, lang, intake: s.intake, contact: c, consent: true, ...(honeypot ? { website: honeypot } : {}) });
      const block = res.block;
      update((p) => ({
        messages: [...p.messages, ...(block ? [{ id: uid(), role: "bot" as const, kind: "flow" as const, blocks: [block] }] : [])],
        intake: {} as Intake,
        left: 0,
        history: [...p.history, { role: "assistant", text: `Booking request sent (${res.ref}).` }],
      }));
      return undefined;
    } catch {
      return L("err_send");
    }
  }

  // ===== BAGIAN 6: Links and WhatsApp =====
  const resolve = (url: string) => {
    try {
      return new URL(url, apiBase || window.location.href).toString();
    } catch {
      return url;
    }
  };
  function onLink(url: string, kind: "whatsapp" | "page" | "tel") {
    if (kind === "whatsapp" && config.demo) {
      // Demo businesses have no real WhatsApp number: show the message that would be sent.
      const text = decodeURIComponent(new URL(url).searchParams.get("text") ?? "");
      setPreview(text);
      return;
    }
    window.open(url, "_blank", "noopener");
  }

  function restart() {
    clear(storeKey);
    setMenu("");
    update({ messages: [], intake: {}, history: [], left: 0, sessionId: uid() });
  }

  function setLang(next: Lang) {
    setMenu("");
    update({ lang: next });
    // Re-draw the current booking question in the new language.
    if (s.left > 0) setTimeout(() => void run({ action: { type: "edit" } }, null), 0);
  }

  // Pages can open the chat and start a flow: window.dispatchEvent(new CustomEvent("frontdesk:open", { detail: { flow: "price" } }))
  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ tenant?: string; flow?: "price" | "problem" | "question" }>).detail ?? {};
      if (d.tenant && d.tenant !== slug) return;
      setNudge(false);
      update({ open: true, nudgeDone: true });
      if (d.flow && d.flow !== "question") act({ type: "start", flow: d.flow }, d.flow === "price" ? L("start_price") : L("start_problem"));
      else setTimeout(() => input.current?.focus(), 50);
    };
    window.addEventListener("frontdesk:open", onOpen);
    return () => window.removeEventListener("frontdesk:open", onOpen);
  });

  // ===== BAGIAN 7: Auto-scroll and Escape =====
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const last = s.messages[s.messages.length - 1];
    if (last?.role === "bot" && lastBot.current) box.scrollTop = Math.max(0, lastBot.current.offsetTop - 12);
    else box.scrollTop = box.scrollHeight;
  }, [s.messages.length, pending, open]);

  useEffect(() => {
    if (mode !== "launcher" || !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (preview) setPreview(undefined);
        else if (menu) setMenu("");
        else update({ open: false });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, open, menu, preview]);

  // ===== BAGIAN 8: Welcome screen =====
  const lastBotIndex = (() => {
    for (let i = s.messages.length - 1; i >= 0; i--) if (s.messages[i]!.role === "bot") return i;
    return -1;
  })();
  const startOptions: Array<{ label: string; action: Action; tone: string }> = [
    ...(config.hasProblems ? [{ label: L("start_problem"), action: { type: "start", flow: "problem" } as Action, tone: "primary" }] : []),
    { label: L("start_price"), action: { type: "start", flow: "price" }, tone: config.hasProblems ? "default" : "primary" },
    { label: L("start_question"), action: { type: "start", flow: "question" }, tone: "quiet" },
  ];
  const props = (active: boolean): BlockProps => ({ lang, active: active && !pending, business: config.name, onAction: act, onLink, onContact: submitContact, resolve });

  // ===== BAGIAN 9: Rendering =====
  const style = brandVars(config.brand.color, config.brand.ink);
  const launcherText = s.left > 0 ? (s.left === 1 ? L("resume_one") : L("resume_many", { n: s.left })) : pick(config.widget.launcher, lang);

  const panel = (
    <div class={`fd-panel fd-panel--${mode}`} role={mode === "launcher" ? "dialog" : "region"} aria-label={`${config.name} ${L("ai_assistant")}`} lang={lang}>
      <header class="fd-head">
        <div class="fd-head__id">
          <span class="fd-mark" aria-hidden="true">
            {config.brand.initials}
          </span>
          <span class="fd-head__text">
            <span class="fd-head__name">
              <span class="fd-head__title">{config.name}</span>
              <span class="fd-tag">{L("ai_assistant")}</span>
            </span>
            <span class={`fd-head__status${team.online ? " is-online" : ""}`}>
              <i aria-hidden="true" />
              <span class="fd-head__statustext">{team.text}</span>
            </span>
          </span>
        </div>
        <div class="fd-head__tools">
          <button type="button" class="fd-icon-btn" aria-label={L("language")} aria-expanded={menu === "lang"} onClick={() => setMenu(menu === "lang" ? "" : "lang")}>
            <IconGlobe />
          </button>
          <button type="button" class="fd-icon-btn" aria-label={L("menu")} aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? "" : "more")}>
            <IconMore />
          </button>
          {mode === "launcher" && (
            <button type="button" class="fd-icon-btn" aria-label={L("close")} onClick={() => update({ open: false })}>
              <IconClose />
            </button>
          )}
        </div>
        {progress && (
          <div class="fd-progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.n} aria-label={progress.label}>
            <span class="fd-progress__track">
              <span class="fd-progress__bar" style={{ width: `${Math.round(progress.fill * 100)}%` }} />
            </span>
            <span class="fd-progress__label">{progress.label}</span>
          </div>
        )}
        {menu === "lang" && (
          <div class="fd-menu" role="menu">
            {config.locale.languages.map((l) => (
              <button key={l} type="button" role="menuitemradio" aria-checked={l === lang} class={`fd-menu__item${l === lang ? " is-on" : ""}`} onClick={() => setLang(l)} lang={l}>
                {LANG_NAMES[l]}
              </button>
            ))}
          </div>
        )}
        {menu === "more" && (
          <div class="fd-menu" role="menu">
            <button type="button" role="menuitem" class="fd-menu__item" onClick={() => onLink(`https://wa.me/${config.contact.whatsapp}?text=${encodeURIComponent(L("wa_hello"))}`, "whatsapp")}>
              <IconMessage /> {L("talk_human")}
            </button>
            {!config.demo && (
              <a role="menuitem" class="fd-menu__item" href={`tel:${config.contact.phone.replace(/[^\d+]/g, "")}`}>
                <IconPhone /> {L("call_us", { phone: config.contact.phone })}
              </a>
            )}
            <button type="button" role="menuitem" class="fd-menu__item" onClick={restart}>
              <IconRestart /> {L("restart")}
            </button>
          </div>
        )}
      </header>

      <div class="fd-log" ref={scroller} aria-live="polite" aria-busy={pending} tabIndex={-1}>
        {config.demo && <p class="fd-demo-note">{L("demo_label")}</p>}
        <div class="fd-msg fd-msg--bot fd-msg--welcome">
          <div class="fd-bubble">
            <p>{pick(config.widget.greeting, lang)}</p>
          </div>
          {s.messages.length === 0 && (
            <>
              <div class="fd-choices fd-choices--grid fd-choices--start">
                {startOptions.map((o) => (
                  <button key={o.label} type="button" class={`fd-choice fd-choice--grid fd-tone--${o.tone}`} onClick={() => act(o.action, o.label)}>
                    <span class="fd-choice__label">{o.label}</span>
                  </button>
                ))}
              </div>
              {config.trust.length > 0 && (
                <ul class="fd-trust">
                  {config.trust.map((x) => (
                    <li key={x.en}>{pick(x, lang)}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        {s.messages.map((m, i) =>
          m.role === "user" ? (
            <div key={m.id} class="fd-msg fd-msg--user">
              <div class="fd-bubble">{m.text}</div>
            </div>
          ) : (
            <div key={m.id} ref={i === lastBotIndex ? lastBot : undefined} class={`fd-msg fd-msg--bot fd-kind--${m.kind}${i === lastBotIndex ? "" : " is-past"}`}>
              {m.blocks.map((b, j) => (
                <BlockView key={j} block={b} p={props(i === lastBotIndex)} />
              ))}
            </div>
          ),
        )}
        {pending && (
          <div class="fd-msg fd-msg--bot">
            <div class="fd-status">
              <span class="fd-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              {status && <span>{status}</span>}
            </div>
          </div>
        )}
      </div>

      <form
        class="fd-compose"
        onSubmit={(e) => {
          e.preventDefault();
          sendText();
        }}
      >
        <textarea
          ref={input}
          class="fd-compose__input"
          rows={1}
          maxLength={500}
          placeholder={L("placeholder")}
          value={draft}
          aria-label={L("placeholder")}
          onInput={(e) => {
            const el = e.target as HTMLTextAreaElement;
            setDraft(el.value);
            el.style.height = "auto";
            el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
              e.preventDefault();
              sendText();
            }
          }}
        />
        <button type="submit" class="fd-send" aria-label={L("send")} disabled={pending || !draft.trim()}>
          <IconSend />
        </button>
      </form>
      <footer class="fd-foot">
        <span>{L("footnote")}</span>
        {config.widget.showPoweredBy && <span class="fd-foot__by">{L("powered_by")}</span>}
      </footer>

      {preview !== undefined && (
        <div class="fd-sheet" role="dialog" aria-label="WhatsApp">
          <div class="fd-sheet__card">
            <p class="fd-sheet__title">
              <IconMessage /> WhatsApp
            </p>
            <p class="fd-sheet__hint">{L("demo_wa_hint")}</p>
            <pre class="fd-sheet__msg">{preview}</pre>
            <button type="button" class="fd-btn fd-btn--primary fd-btn--block" onClick={() => setPreview(undefined)}>
              <IconBack /> {L("ok")}
            </button>
          </div>
        </div>
      )}
    </div>
  );

  if (mode === "inline") return <div class="fd-root fd-root--inline" style={style}>{panel}</div>;

  return (
    <div class={`fd-root fd-root--${config.widget.position}${open ? " is-open" : ""}`} style={style}>
      {open && panel}
      {!open && nudge && config.widget.nudge && (
        <div class="fd-nudge" role="status">
          <button type="button" class="fd-nudge__text" onClick={() => (setNudge(false), update({ open: true, nudgeDone: true }))}>
            {pick(config.widget.nudge.text, lang)}
          </button>
          <button type="button" class="fd-nudge__close" aria-label={L("close")} onClick={() => (setNudge(false), update({ nudgeDone: true }))}>
            <IconClose size={14} />
          </button>
        </div>
      )}
      <button
        type="button"
        class={`fd-launcher${open ? " is-open" : ""}${s.left > 0 ? " has-resume" : ""}`}
        aria-expanded={open}
        aria-label={open ? L("close") : launcherText}
        onClick={() => (setNudge(false), update((p) => ({ open: !p.open, nudgeDone: true })))}
      >
        {open ? (
          <IconClose />
        ) : (
          <>
            <span class="fd-launcher__icon">
              <IconChat />
              <i class={team.online ? "is-online" : ""} />
            </span>
            <span class="fd-launcher__text">{launcherText}</span>
          </>
        )}
      </button>
    </div>
  );
}
