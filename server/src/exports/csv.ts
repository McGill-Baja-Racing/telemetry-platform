import { HOLD_MS } from "../formulas/evaluate.ts";

/** A sample as exports read it: milliseconds since 1970, CAN ID, and the value as logged. */
export type Sample = [ms: number, canId: number, value: number];

export type ExportRun = { name: string; startMs: number; gpsTime: boolean };

/** A column: the run's name, a time, or a signal whose logged value is divided by `divisor`. */
export type Cell = "run" | "time" | "utc" | { canId: number; divisor: number };

/** A row `stepMs` apart, or one per sample of the signal `canId`. */
export type Rows = { stepMs: number } | { canId: number };

function csvField(text: string) {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function csvLine(fields: string[]) {
  return `${fields.map(csvField).join(",")}\r\n`;
}

/** Seconds from the start of the run, and the time of day when the run has GPS time. */
function times(run: ExportRun) {
  return {
    time: (ms: number) => ((ms - run.startMs) / 1000).toFixed(3),
    utc: run.gpsTime ? (ms: number) => new Date(ms).toISOString() : () => "",
  };
}

type Span = { fromMs: number; toMs: number };

/** Writes the row at a time: a signal's cell holds its last value up to `HOLD_MS`. */
function rowWriter(run: ExportRun, cells: Cell[], latest: Map<number, Sample>) {
  const { time, utc } = times(run);
  const name = csvField(run.name);
  const write = cells.map((cell) => {
    if (cell === "run") return () => name;
    if (cell === "time") return time;
    if (cell === "utc") return utc;
    return (ms: number) => {
      const sample = latest.get(cell.canId);
      return sample && ms - sample[0] <= HOLD_MS ? String(sample[2] / cell.divisor) : "";
    };
  });
  return (ms: number) => `${write.map((cell) => cell(ms)).join(",")}\r\n`;
}

/**
 * The times of the rows `stepMs` apart that fall before a time. Each is computed from the start, so
 * that steps such as 1000 / 3 ms do not drift.
 */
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

/** Text is sent once it is this long, so that a long gap or a large batch streams too. */
const CHUNK_LENGTH = 1 << 20;

/** A last sample after every other, of no signal, for the rows that wait for the next sample. */
async function* withEnd(batches: AsyncIterable<Sample[]> | Iterable<Sample[]>) {
  yield* batches;
  yield [[Number.POSITIVE_INFINITY, -1, 0] satisfies Sample];
}

/**
 * One row per time with a column per cell, from a run's samples in time order. Samples before
 * `fromMs` only fill the first rows. A row per sample of a signal is written once every sample of
 * its millisecond is in, so the other cells are not one sample behind.
 */
export async function* wideRows(
  batches: AsyncIterable<Sample[]> | Iterable<Sample[]>,
  run: ExportRun,
  cells: Cell[],
  rows: Rows,
  span: Span,
): AsyncGenerator<string> {
  const latest = new Map<number, Sample>();
  const row = rowWriter(run, cells, latest);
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
): AsyncGenerator<string> {
  const { time, utc } = times(run);
  const start = withRun ? `${csvField(run.name)},` : "";
  const parts = new Map(
    [...signals].map(([canId, { name, node, units, divisor }]) => [
      canId,
      { middle: `,${csvField(name)},${csvField(node)},`, end: `,${csvField(units)}\r\n`, divisor },
    ]),
  );
  for await (const batch of batches) {
    let text = "";
    for (const [ms, canId, value] of batch) {
      const part = parts.get(canId);
      if (part)
        text += `${start}${time(ms)},${utc(ms)}${part.middle}${value / part.divisor}${part.end}`;
    }
    if (text) yield text;
  }
}
