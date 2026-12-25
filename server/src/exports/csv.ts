import { HOLD_MS } from "../formulas/evaluate.ts";

/** A sample as exports read it: milliseconds since 1970, CAN ID, and the value as logged. */
export type Sample = [ms: number, canId: number, value: number];

export type ExportRun = { name: string; startMs: number; gpsTime: boolean };

export type Cell = "run" | "time" | "utc" | { canId: number; divisor: number };

export type Rows = { stepMs: number } | { canId: number };

/** The decimal mark of the computer that opens the file. With a comma, its Excel parts fields with ";". */
export type Decimal = "." | ",";

function csvOf(decimal: Decimal) {
  const separator = decimal === "," ? ";" : ",";
  const field = (typed: string) => {
    // A spreadsheet would run what starts like a formula.
    const text = typed.replace(/^[=+@\t\r-]+/, "");
    return /["\r\n]/.test(text) || text.includes(separator)
      ? `"${text.replaceAll('"', '""')}"`
      : text;
  };
  return {
    separator,
    field,
    number: (text: string) => (decimal === "," ? text.replace(".", ",") : text),
    line: (fields: string[]) => `${fields.map(field).join(separator)}\r\n`,
  };
}

export function csvLine(fields: string[], decimal: Decimal) {
  return csvOf(decimal).line(fields);
}

function times(run: ExportRun, number: (text: string) => string) {
  return {
    time: (ms: number) => number(((ms - run.startMs) / 1000).toFixed(3)),
    utc: run.gpsTime ? (ms: number) => new Date(ms).toISOString() : () => "",
  };
}

type Span = { fromMs: number; toMs: number };

function rowWriter(run: ExportRun, cells: Cell[], latest: Map<number, Sample>, decimal: Decimal) {
  const { separator, field, number } = csvOf(decimal);
  const { time, utc } = times(run, number);
  const name = field(run.name);
  const write = cells.map((cell) => {
    if (cell === "run") return () => name;
    if (cell === "time") return time;
    if (cell === "utc") return utc;
    return (ms: number) => {
      const sample = latest.get(cell.canId);
      return sample && ms - sample[0] <= HOLD_MS ? number(String(sample[2] / cell.divisor)) : "";
    };
  });
  return (ms: number) => `${write.map((cell) => cell(ms)).join(separator)}\r\n`;
}

/** Each time is computed from the start, so that steps such as 1000 / 3 ms do not drift. */
function gridTimes(stepMs: number, { fromMs, toMs }: Span) {
  let step = 0;
  return function* (beforeMs: number) {
    for (
      let at = fromMs + step * stepMs;
      at < beforeMs && at <= toMs;
      at = fromMs + ++step * stepMs
    ) {
      yield at;
    }
  };
}

const CHUNK_LENGTH = 1 << 20;

async function* withEnd(batches: AsyncIterable<Sample[]> | Iterable<Sample[]>) {
  yield* batches;
  yield [[Number.POSITIVE_INFINITY, -1, 0] satisfies Sample];
}

/**
 * One row per time with a column per cell, from a run's samples in time order; those before
 * `fromMs` only fill the first rows. A row per sample of a signal waits for every sample of its
 * millisecond.
 */
export async function* wideRows(
  batches: AsyncIterable<Sample[]> | Iterable<Sample[]>,
  run: ExportRun,
  cells: Cell[],
  rows: Rows,
  span: Span,
  decimal: Decimal,
): AsyncGenerator<string> {
  const latest = new Map<number, Sample>();
  const row = rowWriter(run, cells, latest, decimal);
  const before = "stepMs" in rows ? gridTimes(rows.stepMs, span) : () => [];
  let pending: number | null = null;
  /** `latest` moves on only once the row of the time given is written. */
  function* rowTimes(batch: Sample[]) {
    for (const sample of batch) {
      const [ms, canId] = sample;
      if (pending !== null && ms > pending) {
        yield pending;
        pending = null;
      }
      yield* before(ms);
      latest.set(canId, sample);
      if ("canId" in rows && canId === rows.canId && ms >= span.fromMs) pending = ms;
    }
  }
  let text = "";
  for await (const batch of withEnd(batches)) {
    for (const at of rowTimes(batch)) {
      text += row(at);
      if (text.length < CHUNK_LENGTH) continue;
      yield text;
      text = "";
    }
  }
  if (text) yield text;
}

export type SignalInfo = { name: string; node: string; units: string; divisor: number };

export const longHeadings = ["time_s", "absolute_time_utc", "signal", "node", "value", "units"];

/** One row per sample, as the logger's own CSV: `longHeadings`, after the run's name if `withRun`. */
export async function* longRows(
  batches: AsyncIterable<Sample[]>,
  run: ExportRun,
  signals: Map<number, SignalInfo>,
  withRun: boolean,
  decimal: Decimal,
): AsyncGenerator<string> {
  const { separator, field, number, line } = csvOf(decimal);
  const { time, utc } = times(run, number);
  const start = withRun ? `${field(run.name)}${separator}` : "";
  const parts = new Map(
    [...signals].map(([canId, { name, node, units, divisor }]) => {
      const middle = `${separator}${field(name)}${separator}${field(node)}${separator}`;
      return [canId, { middle, end: `${separator}${line([units])}`, divisor }];
    }),
  );
  for await (const batch of batches) {
    let text = "";
    for (const [ms, canId, value] of batch) {
      const part = parts.get(canId);
      if (!part) continue;
      const shown = number(String(value / part.divisor));
      text += `${start}${time(ms)}${separator}${utc(ms)}${part.middle}${shown}${part.end}`;
    }
    if (text) yield text;
  }
}
