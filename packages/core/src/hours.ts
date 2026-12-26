/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/hours.ts
 * TUJUAN  : Jam buka bisnis dalam zona waktunya sendiri: apakah tim sedang
 *           online, dan kapan buka lagi. Dipakai widget (status di header)
 *           dan server (menandai job yang masuk di luar jam kerja).
 * BAGIAN  : 1 Waktu lokal di zona bisnis  2 Sedang buka?  3 Buka berikutnya
 * KALAU DIMINTA MENGUBAH
 *   - Jam buka diatur di tenants/<slug>/tenant.json (hours), bukan di sini
 * ========================================================================== */
import type { DayKey, Tenant } from "./schema";

const DAY_KEYS: DayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

// ===== BAGIAN 1: Local time in the business's time zone =====
export interface LocalTime {
  /** 0 = Sunday ... 6 = Saturday */
  day: number;
  /** YYYY-MM-DD */
  date: string;
  /** Minutes since local midnight. */
  minutes: number;
}

export function localTime(now: Date, timeZone: string): LocalTime {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return {
    day,
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// ===== BAGIAN 2: Is the team working right now? =====
export function isOpen(tenant: Pick<Tenant, "hours" | "locale">, now: Date = new Date()): boolean {
  const t = localTime(now, tenant.locale.timezone);
  const ranges = tenant.hours[DAY_KEYS[t.day]!];
  return ranges.some(([from, to]) => t.minutes >= toMinutes(from) && t.minutes < toMinutes(to));
}

// ===== BAGIAN 3: When does the team start again? =====
export interface NextOpening {
  /** 0 = Sunday ... 6 = Saturday */
  day: number;
  time: string;
  /** 0 = later today, 1 = tomorrow, ... */
  inDays: number;
}

export function nextOpening(tenant: Pick<Tenant, "hours" | "locale">, now: Date = new Date()): NextOpening | undefined {
  const t = localTime(now, tenant.locale.timezone);
  for (let offset = 0; offset < 8; offset++) {
    const day = (t.day + offset) % 7;
    const ranges = [...tenant.hours[DAY_KEYS[day]!]].sort((a, b) => toMinutes(a[0]) - toMinutes(b[0]));
    for (const [from] of ranges) {
      if (offset > 0 || toMinutes(from) > t.minutes) return { day, time: from, inDays: offset };
    }
  }
  return undefined;
}

/** Day of the week (0 = Sunday) of a YYYY-MM-DD date, independent of any time zone. */
export function dayOfDate(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

/** YYYY-MM-DD plus a number of days. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + days));
  return next.toISOString().slice(0, 10);
}
