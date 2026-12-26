/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/scripts/knowledge-build.ts
 * TUJUAN  : npm run knowledge:build
 *           Membuat vektor untuk semua file pengetahuan (dan menyimpannya
 *           di cache), supaya start server berikutnya cepat. Server juga
 *           melakukan ini sendiri saat start; perintah ini hanya untuk
 *           mengecek sebelum restart.
 * BAGIAN  : 1 Bangun
 * ========================================================================== */
import { setup } from "./cli";

// ===== BAGIAN 1: Build =====
const started = Date.now();
const { registry } = await setup();
console.log(`done: ${registry.size} businesses in ${Date.now() - started} ms`);
