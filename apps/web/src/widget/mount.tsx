/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/widget/mount.tsx
 * TUJUAN  : Memasang widget di halaman mana pun: membuat wadah dengan
 *           Shadow DOM (gaya widget tidak bocor ke website klien dan
 *           sebaliknya), mengambil config bisnis, lalu menggambar widget.
 * BAGIAN  : 1 Opsi  2 Fungsi pasang
 * KALAU DIMINTA MENGUBAH
 *   - Posisi wadah di halaman: BAGIAN 2 (host.style)
 * ========================================================================== */
import { render } from "preact";
import type { Lang } from "@frontdesk/core/ui";
import { createApi } from "./api";
import css from "./widget.css?inline";
import { Widget } from "./Widget";

// ===== BAGIAN 1: Options =====
export interface MountOptions {
  tenant: string;
  /** Where the Frontdesk server lives. Defaults to the page's own origin. */
  api?: string;
  mode?: "launcher" | "inline";
  /** For inline mode: the element the chat is drawn into. */
  target?: HTMLElement;
  lang?: Lang;
  open?: boolean;
}

// ===== BAGIAN 2: Mounting =====
export async function mountWidget(o: MountOptions): Promise<{ destroy: () => void }> {
  const mode = o.mode ?? "launcher";
  const base = o.api ?? window.location.origin;
  const api = createApi(base, o.tenant);
  const host = document.createElement("div");
  host.setAttribute("data-frontdesk", o.tenant);
  if (mode === "launcher") {
    host.style.cssText = "position:fixed;inset:auto 0 0 auto;z-index:2147483000;";
    document.body.appendChild(host);
  } else {
    host.style.cssText = "display:block;height:100%;";
    (o.target ?? document.body).appendChild(host);
  }
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = css;
  root.appendChild(style);
  const mountPoint = document.createElement("div");
  // Inline mode fills its container, so the message list scrolls inside it.
  if (mode === "inline") mountPoint.style.cssText = "height:100%;";
  root.appendChild(mountPoint);
  const config = await api.config();
  render(<Widget api={api} apiBase={base} config={config} mode={mode} {...(o.lang ? { lang: o.lang } : {})} startOpen={!!o.open} />, mountPoint);
  return {
    destroy: () => {
      render(null, mountPoint);
      host.remove();
    },
  };
}
