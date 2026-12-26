/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/pages/art.tsx
 * TUJUAN  : Ilustrasi kecil bergerak per jenis bisnis (aircon, plumbing,
 *           renovation). Dipakai di kartu demo halaman produk dan di hero
 *           website demo. Murni SVG + animasi CSS (kelas .art-*), tanpa
 *           JavaScript per frame, jadi ringan di HP dan laptop biasa.
 * BAGIAN  : 1 Aircon  2 Plumbing  3 Renovation  4 Pemilih
 * KALAU DIMINTA MENGUBAH
 *   - Gerakan: art.css
 * ========================================================================== */
import "./art.css";

// ===== BAGIAN 1: Aircon (wall unit, cool air, a drip at the tray) =====
function Aircon() {
  return (
    <svg class="art art--aircon" viewBox="0 0 240 160" role="img" aria-label="Wall aircon unit blowing cool air">
      <rect x="28" y="22" width="184" height="58" rx="14" class="art-body" />
      <rect x="28" y="64" width="184" height="16" rx="6" class="art-shade" />
      <rect x="44" y="70" width="152" height="5" rx="2.5" class="art-louver" />
      <circle cx="190" cy="38" r="3.5" class="art-led" />
      <text x="168" y="42" class="art-lcd">18°</text>
      <g class="art-air">
        <path d="M60 92 C 70 112, 50 124, 62 146" />
        <path d="M100 92 C 110 114, 90 126, 102 150" />
        <path d="M140 92 C 150 112, 130 124, 142 146" />
        <path d="M180 92 C 190 114, 170 126, 182 150" />
      </g>
      <circle cx="44" cy="86" r="3.2" class="art-drip" />
    </svg>
  );
}

// ===== BAGIAN 2: Plumbing (sink trap with water running through) =====
function Plumbing() {
  return (
    <svg class="art art--plumbing" viewBox="0 0 240 160" role="img" aria-label="Sink with water draining through the pipe trap">
      <path d="M58 18 h 22 v 8 h -14 v 10" class="art-tap" />
      <g class="art-drops">
        <circle cx="66" cy="40" r="2.6" />
        <circle cx="66" cy="40" r="2.6" />
        <circle cx="66" cy="40" r="2.6" />
      </g>
      <path d="M24 48 H 156 L 146 76 H 34 Z" class="art-body" />
      <path d="M40 56 H 140 L 134 70 H 46 Z" class="art-shade" />
      <path d="M90 76 V 108 a 20 20 0 0 0 40 0 V 98 H 226" class="art-pipe" />
      <path d="M90 76 V 108 a 20 20 0 0 0 40 0 V 98 H 226" class="art-flow" />
      <rect x="80" y="84" width="20" height="8" rx="3" class="art-shade" />
      <rect x="120" y="96" width="20" height="8" rx="3" class="art-shade" />
      <path d="M220 60 V 150" class="art-floor" />
      <path d="M14 148 H 220" class="art-floor" />
    </svg>
  );
}

// ===== BAGIAN 3: Renovation (tiles laid row by row, a tape measure) =====
function Renovation() {
  const tiles = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) tiles.push({ x: 24 + c * 32 + (r % 2) * 8, y: 54 + r * 26, d: (r * 6 + c) * 0.12 });
  return (
    <svg class="art art--renovation" viewBox="0 0 240 160" role="img" aria-label="Floor tiles being laid">
      <path d="M20 46 H 220" class="art-floor" />
      <g class="art-tiles">
        {tiles.map((t) => (
          <rect key={`${t.x}-${t.y}`} x={t.x} y={t.y} width="28" height="22" rx="3" style={{ animationDelay: `${t.d}s` }} />
        ))}
      </g>
      <g class="art-tape">
        <rect x="150" y="12" width="70" height="22" rx="6" class="art-body" />
        <path d="M20 23 H 150" class="art-tape-line" />
        <path d="M30 18 v10 M50 18 v6 M70 18 v10 M90 18 v6 M110 18 v10 M130 18 v6" class="art-ticks" />
      </g>
    </svg>
  );
}

// ===== BAGIAN 4: Picker =====
export function TradeArt({ vertical }: { vertical: string }) {
  if (vertical === "plumbing") return <Plumbing />;
  if (vertical === "renovation") return <Renovation />;
  return <Aircon />;
}
