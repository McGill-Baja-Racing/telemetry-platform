export function formatClock(seconds: number, milliseconds = true) {
  const ms = Math.round(seconds * 1000);
  const minutes = Math.floor(ms / 60_000);
  const secs = String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0");
  const rest = String(ms % 1000).padStart(3, "0");
  return milliseconds ? `${minutes}:${secs}.${rest}` : `${minutes}:${secs}`;
}

/** GPS gives 5 fixes a second: a finer lap time would be made up. */
export function formatLap(seconds: number) {
  return formatClock(seconds).slice(0, -2);
}

export function formatValue(value: number | null | undefined, digits: number) {
  if (value === null || value === undefined) return "–";
  return value.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatChange(value: number, digits: number) {
  const size = formatValue(Math.abs(value), digits);
  if (size === formatValue(0, digits)) return size;
  return `${value > 0 ? "+" : "−"}${size}`;
}

export function localDay(time: string | number) {
  const date = new Date(time);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

export function isDay(value: unknown): value is string {
  return typeof value === "string" && localDay(`${value}T00:00`) === value;
}

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const shortFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export function shortDay(day: string) {
  const date = new Date(`${day}T00:00`);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return (thisYear ? shortFormat : dayFormat).format(date);
}

export const momentFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatDays([from, to]: [string, string]) {
  return dayFormat.formatRange(new Date(`${from}T00:00`), new Date(`${to}T00:00`));
}

export const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

const weekday = { weekday: "long", month: "long", day: "numeric" } as const;
const weekdayFormat = new Intl.DateTimeFormat(undefined, weekday);
const pastFormat = new Intl.DateTimeFormat(undefined, { ...weekday, year: "numeric" });

export function testDay(iso: string) {
  const date = new Date(iso);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return (thisYear ? weekdayFormat : pastFormat).format(date);
}

export function countOf(count: number, word: string, plural = `${word}s`) {
  return `${count} ${count === 1 ? word : plural}`;
}

const percentFormat = new Intl.NumberFormat(undefined, { style: "percent" });

export function formatPercent(share: number) {
  return percentFormat.format(share);
}
