/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/scripts/purge.ts
 * TUJUAN  : npm run purge
 *           Menghapus booking dan log yang lebih tua dari retentionDays
 *           tiap bisnis. Server juga melakukannya otomatis tiap 6 jam.
 * BAGIAN  : 1 Hapus
 * ========================================================================== */
import { purgeAll } from "../boot";
import { setup } from "./cli";

// ===== BAGIAN 1: Purge =====
const { registry, store } = await setup({ quiet: true });
await purgeAll(registry, store, new Date(), (m) => console.log(m));
console.log("purge finished");
