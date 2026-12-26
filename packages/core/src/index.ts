/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/index.ts
 * TUJUAN  : Pintu keluar paket core: semua yang dipakai server dan widget.
 * BAGIAN  : 1 Ekspor
 * ========================================================================== */

// ===== BAGIAN 1: Exports =====
export * from "./text";
export * from "./schema";
export * from "./hours";
export * from "./pricing";
export * from "./contract";
export * from "./intake";
export * from "./summary";
export { t, missingKeys, type UiKey } from "./ui";
