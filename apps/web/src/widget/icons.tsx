/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/widget/icons.tsx
 * TUJUAN  : Ikon kecil (SVG) yang dipakai widget. Digambar sendiri, tanpa
 *           logo merek pihak lain.
 * BAGIAN  : 1 Ikon
 * ========================================================================== */
import type { JSX } from "preact";

// ===== BAGIAN 1: Icons =====
type P = { size?: number };
const svg = (size: number, children: JSX.Element | JSX.Element[], fill = false) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const IconChat = ({ size = 22 }: P) => svg(size, <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12Z" />);
export const IconClose = ({ size = 20 }: P) => svg(size, [<path d="M6 6l12 12" />, <path d="M18 6 6 18" />]);
export const IconGlobe = ({ size = 18 }: P) => svg(size, [<circle cx="12" cy="12" r="9" />, <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />]);
export const IconMore = ({ size = 18 }: P) => svg(size, [<circle cx="5" cy="12" r="1.6" />, <circle cx="12" cy="12" r="1.6" />, <circle cx="19" cy="12" r="1.6" />], true);
export const IconSend = ({ size = 18 }: P) => svg(size, [<path d="M5 12h13" />, <path d="m13 6 6 6-6 6" />]);
export const IconPhone = ({ size = 16 }: P) => svg(size, <path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />);
export const IconMessage = ({ size = 16 }: P) => svg(size, [<path d="M4 5h16v11H9l-5 4V5Z" />, <path d="M8 10h8M8 13h5" />]);
export const IconCheck = ({ size = 16 }: P) => svg(size, <path d="m5 12.5 4.5 4.5L19 7.5" />);
export const IconBack = ({ size = 16 }: P) => svg(size, [<path d="M19 12H6" />, <path d="m11 6-6 6 6 6" />]);
export const IconAlert = ({ size = 18 }: P) => svg(size, [<path d="M12 3 2 20h20L12 3Z" />, <path d="M12 10v4M12 17.5v.01" />]);
export const IconLink = ({ size = 14 }: P) => svg(size, [<path d="M14 4h6v6" />, <path d="M20 4 10 14" />, <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />]);
export const IconMinus = ({ size = 16 }: P) => svg(size, <path d="M5 12h14" />);
export const IconPlus = ({ size = 16 }: P) => svg(size, [<path d="M5 12h14" />, <path d="M12 5v14" />]);
export const IconRestart = ({ size = 16 }: P) => svg(size, [<path d="M4 12a8 8 0 1 0 2.4-5.7" />, <path d="M4 4v4.5h4.5" />]);
