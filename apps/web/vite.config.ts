/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/vite.config.ts
 * TUJUAN  : Build halaman web: halaman produk (/), situs demo (/demo/<slug>)
 *           dan dashboard pemilik (/admin). Saat npm run dev, /api
 *           diteruskan ke server di port 3002.
 * BAGIAN  : 1 Konfigurasi
 * ========================================================================== */
import preact from "@preact/preset-vite";
import { resolve } from "node:path";
import { defineConfig } from "vite";

// ===== BAGIAN 1: Config =====
export default defineConfig({
  plugins: [preact()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(__dirname, "index.html"),
        demo: resolve(__dirname, "demo.html"),
        admin: resolve(__dirname, "admin.html"),
      },
    },
  },
  server: {
    port: 5174,
    proxy: { "/api": "http://127.0.0.1:3002" },
  },
});
