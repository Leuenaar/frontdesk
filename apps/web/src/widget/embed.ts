/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/widget/embed.ts
 * TUJUAN  : Isi file widget.js. Membaca atribut di tag <script> yang
 *           ditempel klien, lalu memasang widget otomatis:
 *   <script src="https://frontdesk.example.com/widget.js" data-tenant="aircon" defer></script>
 * BAGIAN  : 1 Membaca tag script  2 Pasang otomatis
 * KALAU DIMINTA MENGUBAH
 *   - Atribut yang didukung: BAGIAN 1 (data-tenant, data-lang, data-open)
 * ========================================================================== */
import { mountWidget } from "./mount";

// ===== BAGIAN 1: Reading the script tag =====
const script = document.currentScript as HTMLScriptElement | null;
const tenant = script?.dataset.tenant;
const api = script?.src ? new URL(script.src).origin : window.location.origin;

// ===== BAGIAN 2: Auto-mount =====
function start() {
  if (!tenant) {
    console.warn("[frontdesk] add data-tenant=\"your-business\" to the widget <script> tag");
    return;
  }
  mountWidget({ tenant, api, ...(script?.dataset.lang ? { lang: script.dataset.lang as never } : {}), open: script?.dataset.open === "true" }).catch((e) =>
    console.warn(`[frontdesk] could not start: ${e instanceof Error ? e.message : String(e)}`),
  );
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();

export { mountWidget };
