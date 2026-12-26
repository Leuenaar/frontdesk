/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/types.ts
 * TUJUAN  : Hanya tipe (tanpa kode), supaya widget bisa memakai bentuk data
 *           yang sama tanpa ikut membawa pustaka validasi (zod) ke browser.
 * BAGIAN  : 1 Ekspor tipe
 * ========================================================================== */

// ===== BAGIAN 1: Type-only exports =====
export type { Action, Block, ChatReply, Choice, Field, Flow, Intake, ReplyKind, Turn } from "./contract";
export type { Estimate, EstimateLine } from "./pricing";
export type { Lang, LText } from "./text";
