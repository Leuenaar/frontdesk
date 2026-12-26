import { mountWidget } from "./mount";

// Reading the script tag
const script = document.currentScript as HTMLScriptElement | null;
const tenant = script?.dataset.tenant;
const api = script?.src ? new URL(script.src).origin : window.location.origin;

// Auto-mount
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
