import type { CalendarDef, SDate } from './db';

export const GREGORIAN_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Howard Hinnant's days-from-civil (proleptic Gregorian). Day 0 = 1970-01-01.
function daysFromCivil(y: number, m: number, d: number) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export const monthNames = (cal: CalendarDef) =>
  cal.type === 'gregorian' ? GREGORIAN_MONTHS : cal.months.map((m) => m.name);

export const daysInMonth = (cal: CalendarDef, y: number, m: number) => {
  if (cal.type === 'gregorian') return m === 2 ? (isLeap(y) ? 29 : 28) : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ?? 31;
  return cal.months[m - 1]?.days ?? 30;
};
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export const yearLength = (cal: CalendarDef) =>
  cal.type === 'gregorian' ? 365.2425 : Math.max(1, cal.months.reduce((s, m) => s + (m.days || 0), 0));

/** Absolute day number of a story date. Missing month/day = start of year/month. */
export function absDay(cal: CalendarDef, dt: SDate): number {
  const m = dt.m ?? 1;
  const d = dt.d ?? 1;
  if (cal.type === 'gregorian') return daysFromCivil(dt.y, m, d);
  const yl = yearLength(cal);
  let before = 0;
  for (let i = 0; i < m - 1 && i < cal.months.length; i++) before += cal.months[i].days || 0;
  return dt.y * yl + before + (d - 1);
}

export function formatDate(cal: CalendarDef, dt: SDate | undefined | null): string {
  if (!dt) return '';
  const names = monthNames(cal);
  const yr = cal.type === 'gregorian' && dt.y <= 0 ? `${1 - dt.y} BC` : `${dt.y}`;
  const era = cal.era ? ` ${cal.era}` : '';
  const parts: string[] = [];
  if (dt.d && dt.m) parts.push(String(dt.d));
  if (dt.m) parts.push(names[dt.m - 1] ?? `M${dt.m}`);
  parts.push(yr + era);
  return parts.join(' ');
}

export function humanGap(cal: CalendarDef, days: number): string {
  if (days <= 0) return 'same day';
  const yl = yearLength(cal);
  const ml = cal.type === 'gregorian' ? 30.44 : yl / Math.max(1, cal.months.length);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (days >= yl) {
    const y = Math.round((days / yl) * 10) / 10;
    return `${y % 1 === 0 ? y : y.toFixed(1)} year${y === 1 ? '' : 's'}`;
  }
  if (days >= ml) return plural(Math.round(days / ml), 'month');
  if (days >= 7) return plural(Math.round(days / 7), 'week');
  return plural(Math.round(days), 'day');
}

export const isValidDate = (dt: SDate | null | undefined): dt is SDate =>
  !!dt && Number.isFinite(dt.y);
