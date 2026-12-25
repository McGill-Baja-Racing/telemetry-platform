/**
 * Seconds as minutes, seconds and milliseconds, such as 518.512 → "8:38.512", or "8:38" without
 * milliseconds. Cut like a stopwatch, not rounded, so a time reads the same either way.
 */
export function formatClock(seconds: number, milliseconds = true) {
  const ms = Math.round(seconds * 1000);
  const minutes = Math.floor(ms / 60_000);
  const secs = String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0");
  const rest = String(ms % 1000).padStart(3, "0");
  return milliseconds ? `${minutes}:${secs}.${rest}` : `${minutes}:${secs}`;
}

/** A lap time, such as "1:02.3": at 5 GPS fixes a second, a finer one would be made up. */
export function formatLap(seconds: number) {
  return formatClock(seconds).slice(0, -2);
}

/** A measured value with `digits` decimals, such as "2,823" or "42.6", or a dash without one. */
export function formatValue(value: number | null | undefined, digits: number) {
  if (value === null || value === undefined) return "–";
  return value.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** A difference with its sign, such as "+1.2" or "−0.30", and no sign when it rounds to zero. */
export function formatChange(value: number, digits: number) {
  const size = formatValue(Math.abs(value), digits);
  if (size === formatValue(0, digits)) return size;
  return `${value > 0 ? "+" : "−"}${size}`;
}

/** The local day of a moment, such as "2026-11-08". Days in this form sort and compare as text. */
export function localDay(time: string | number) {
  const date = new Date(time);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

/** Whether a value, such as one read from the address, is a day that exists in that form. */
export function isDay(value: unknown): value is string {
  return typeof value === "string" && localDay(`${value}T00:00`) === value;
}

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const shortFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** A day in as few words as it takes, such as "Nov 8", or "Nov 8, 2025" for another year. */
export function shortDay(day: string) {
  const date = new Date(`${day}T00:00`);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return (thisYear ? shortFormat : dayFormat).format(date);
}

export const momentFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

/** A day or a range of days, such as "Nov 8, 2026" or "Nov 1 – 8, 2026". */
export function formatDays([from, to]: [string, string]) {
  return dayFormat.formatRange(new Date(`${from}T00:00`), new Date(`${to}T00:00`));
}

export const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

const weekday = { weekday: "long", month: "long", day: "numeric" } as const;
const weekdayFormat = new Intl.DateTimeFormat(undefined, weekday);
const pastFormat = new Intl.DateTimeFormat(undefined, { ...weekday, year: "numeric" });

/** The day of a run as the team names test days, such as "Saturday, November 8". */
export function testDay(iso: string) {
  const date = new Date(iso);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return (thisYear ? weekdayFormat : pastFormat).format(date);
}

/** A count with its word, such as "1 run" or "3 replies". */
export function countOf(count: number, word: string, plural = `${word}s`) {
  return `${count} ${count === 1 ? word : plural}`;
}

const percentFormat = new Intl.NumberFormat(undefined, { style: "percent" });

/** A share from 0 to 1 as a whole percentage, such as "42%". */
export function formatPercent(share: number) {
  return percentFormat.format(share);
}
