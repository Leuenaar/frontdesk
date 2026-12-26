/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/vite.widget.config.ts
 * TUJUAN  : Build widget menjadi SATU file (dist/widget.js) yang dipasang
 *           klien dengan satu baris <script>. Gaya (CSS) ikut di dalam file
 *           dan dipasang di Shadow DOM, jadi tidak bentrok dengan website
 *           klien.
 * BAGIAN  : 1 Konfigurasi
 * ========================================================================== */
import preact from "@preact/preset-vite";
import { resolve } from "node:path";
import { defineConfig } from "vite";

// ===== BAGIAN 1: Config =====
export default defineConfig({
  plugins: [preact()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "dist",
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, "src/widget/embed.ts"),
      name: "Frontdesk",
      formats: ["iife"],
      fileName: () => "widget.js",
    },
  },
});
