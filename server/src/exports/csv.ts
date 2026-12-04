/** A sample as exports read it: milliseconds since 1970, CAN ID, and the value as logged. */
export type Sample = [ms: number, canId: number, value: number];

export type ExportRun = { name: string; startMs: number; gpsTime: boolean };

/** A column: the run's name, a time, or a signal whose logged value is divided by `divisor`. */
export type Cell = "run" | "time" | "utc" | { canId: number; divisor: number };

/** A row `stepMs` apart, or one per sample of the signal `canId`. */
export type Rows = { stepMs: number } | { canId: number };

/**
 * A value older than this is left empty rather than repeated, so a node that stopped sending does
 * not look steady. GPS fixes come five times a second.
 */
export const HOLD_MS = 1000;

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

/** Text is cut into pieces of this length, so that a long gap or a large batch streams too. */
const CHUNK_LENGTH = 1 << 20;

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
  const keyed = ([ms, canId]: Sample) =>
    "canId" in rows && canId === rows.canId && ms >= span.fromMs;
  const pieces: string[] = [];
  let text = "";
  const write = (at: number) => {
    text += row(at);
    if (text.length >= CHUNK_LENGTH) {
      pieces.push(text);
      text = "";
    }
  };
  let pending: number | null = null;
  /** Writes the row of the sample waiting for its millisecond to end, once `ms` is past it. */
  const settle = (ms: number) => {
    if (pending === null || ms <= pending) return;
    write(pending);
    pending = null;
  };
  const take = (sample: Sample) => {
    settle(sample[0]);
    for (const at of before(sample[0])) write(at);
    latest.set(sample[1], sample);
    if (keyed(sample)) pending = sample[0];
  };
  for await (const batch of batches) {
    for (const sample of batch) take(sample);
    yield* pieces.splice(0);
  }
  settle(Number.POSITIVE_INFINITY);
  for (const at of before(Number.POSITIVE_INFINITY)) write(at);
  yield* pieces.splice(0);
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
