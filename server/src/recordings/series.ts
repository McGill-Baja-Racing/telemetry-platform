import { sql } from "../db/index.ts";
import { type Calculated, calculate } from "../formulas/calculate.ts";
import type { Series as Samples } from "../formulas/evaluate.ts";
import { divisorOf } from "./units.ts";

type Series = {
  /** Seconds from the start of the recording. */
  time: number[];
  /**
   * One array per signal in physical units, aligned with `time`, `null` where the signal has no
   * sample.
   */
  values: Record<string, (number | null)[]>;
  /** Seconds each lowest and highest value covers, or null for the samples as recorded. */
  bucket: number | null;
};

/** A range comes as recorded while it has at most this many samples per time asked for. */
const RAW_PER_POINT = 20;
const RAW_MOST = 50_000;

type Query = {
  recordingId: number;
  startMs: number;
  /** Signal name by CAN ID, in the order the response lists them. */
  signals: Map<number, string>;
  /** Calculated signals, listed after the others, and the CAN ID of each signal they read. */
  calculated: Calculated[];
  canIds: Map<string, number>;
  fromMs: number;
  toMs: number;
  points: number;
};

type Bucket = { ms: number; name: string; min: number; max: number; minFirst: boolean };

function inRange({ recordingId, signals, toMs }: Query, fromMs: number) {
  return sql`
    recording_id = ${recordingId} and can_id in ${sql([...signals.keys()])}
    and time between ${new Date(fromMs).toISOString()}::timestamptz
      and ${new Date(toMs).toISOString()}::timestamptz
  `;
}

/**
 * The lowest and highest value of each signal in each bucket of `bucketMs`. Buckets of whole
 * seconds read `sample_seconds`, each of its rows falling in one bucket, rather than every sample.
 */
function readBuckets(query: Query, bucketMs: number, fromMs: number) {
  const bySecond = bucketMs % 1000 === 0;
  const aggregates = bySecond
    ? sql`min(min) as min, max(max) as max,
        case when first(time, min) = last(time, max) then first(min_first, min)
          else first(time, min) < last(time, max) end as min_first`
    : sql`min(value) as min, max(value) as max,
        first(time, value) <= last(time, value) as min_first`;
  return sql<{ ms: number; can_id: number; min: number; max: number; min_first: boolean }[]>`
    -- Grouping by the bucket itself, not by its conversion to milliseconds, is 10× faster.
    select (extract(epoch from bucket) * 1000)::float8 as ms, can_id, min, max, min_first
    from (
      select
        time_bucket(
          ${bucketMs} * interval '1 millisecond',
          time,
          origin => ${new Date(fromMs).toISOString()}::timestamptz
        ) as bucket,
        can_id, ${aggregates}
      from ${sql(bySecond ? "sample_seconds" : "samples")} where ${inRange(query, fromMs)}
      group by 1, 2
    )
    order by bucket
  `;
}

/** The lowest and highest value of a calculated signal in each bucket of `bucketMs` from `fromMs`. */
function bucketsOf(name: string, series: Samples, fromMs: number, bucketMs: number) {
  const buckets: Bucket[] = [];
  for (let i = 0; i < series.ms.length; i++) {
    const ms = fromMs + Math.floor((series.ms[i] - fromMs) / bucketMs) * bucketMs;
    const value = series.values[i];
    const last = buckets.at(-1);
    if (last?.ms !== ms) buckets.push({ ms, name, min: value, max: value, minFirst: true });
    else if (value < last.min) [last.min, last.minFirst] = [value, false];
    else if (value > last.max) [last.max, last.minFirst] = [value, true];
  }
  return buckets;
}

type Sample = { ms: number; name: string; value: number };

function emptySeries(names: string[]) {
  const series: Series = {
    time: [],
    values: Object.fromEntries(names.map((name) => [name, []])),
    bucket: null,
  };
  const addTime = (time: number) => {
    series.time.push(time);
    for (const values of Object.values(series.values)) values.push(null);
  };
  return { series, addTime };
}

/** The samples of the car's signals and the calculated ones, unless there are more than `most`. */
async function readRaw(query: Query, outputs: Map<string, Samples>, most: number) {
  const { signals } = query;
  const raw =
    signals.size > 0 && most >= 0
      ? await sql<{ ms: number; can_id: number; value: number }[]>`
          select (extract(epoch from time) * 1000)::float8 as ms, can_id, value
          from samples where ${inRange(query, query.fromMs)}
          limit ${most + 1}
        `
      : [];
  if (most < 0 || raw.length > most) return null;
  const samples = raw.map(
    ({ ms, can_id, value }): Sample => ({
      ms,
      name: signals.get(can_id) as string,
      value: value / divisorOf(can_id),
    }),
  );
  for (const [name, output] of outputs) {
    for (const [i, ms] of output.ms.entries()) samples.push({ ms, name, value: output.values[i] });
  }
  return samples.sort((a, b) => a.ms - b.ms);
}

/** The buckets of the car's signals and the calculated ones, in time order. */
async function readAllBuckets(
  query: Query,
  outputs: Map<string, Samples>,
  bucketMs: number,
  fromMs: number,
) {
  const read = query.signals.size > 0 ? await readBuckets(query, bucketMs, fromMs) : [];
  const buckets = read.map(({ ms, can_id, min, max, min_first }): Bucket => {
    const divisor = divisorOf(can_id);
    const name = query.signals.get(can_id) as string;
    return { ms, name, min: min / divisor, max: max / divisor, minFirst: min_first };
  });
  for (const [name, output] of outputs) buckets.push(...bucketsOf(name, output, fromMs, bucketMs));
  return buckets.sort((a, b) => a.ms - b.ms);
}

/**
 * The samples between `fromMs` and `toMs`. When there are too many to send, `points` times instead:
 * each bucket of time keeps its lowest and highest value per signal, in the order they happened, so
 * a one-sample peak such as a hard landing still shows.
 */
export async function readSeries(query: Query): Promise<Series> {
  const { recordingId, signals, calculated, canIds, points } = query;
  const names = [...signals.values(), ...calculated.map(({ key }) => key)];
  const outputs = await calculate(recordingId, calculated, canIds, query.fromMs, query.toMs);
  const calculatedCount = [...outputs.values()].reduce((sum, output) => sum + output.ms.length, 0);
  const most = Math.min(points * RAW_PER_POINT, RAW_MOST) - calculatedCount;
  const raw = await readRaw(query, outputs, most);
  return raw ? rawSeries(names, raw, query.startMs) : bucketSeries(query, names, outputs);
}

function rawSeries(names: string[], raw: Sample[], startMs: number) {
  const { series, addTime } = emptySeries(names);
  for (const sample of raw) {
    const time = (sample.ms - startMs) / 1000;
    const values = series.values[sample.name];
    // Two samples of a signal at the same millisecond get a time each.
    if (series.time.at(-1) !== time || values.at(-1) !== null) addTime(time);
    values[values.length - 1] = sample.value;
  }
  return series;
}

/** Two times per bucket, each signal's lowest and highest value in the order they came. */
async function bucketSeries(query: Query, names: string[], outputs: Map<string, Samples>) {
  const { startMs, points } = query;
  const { series, addTime } = emptySeries(names);

  // Whole milliseconds, rounded up so that a sample at `toMs` still falls in the last bucket, and
  // whole seconds from a second up, which start on a whole second.
  const exactMs = Math.floor((query.toMs - query.fromMs) / Math.floor(points / 2)) + 1;
  const bucketMs = exactMs < 1000 ? exactMs : Math.ceil(exactMs / 1000) * 1000;
  const fromMs = bucketMs % 1000 === 0 ? Math.floor(query.fromMs / 1000) * 1000 : query.fromMs;
  series.bucket = bucketMs / 1000;
  for (const bucket of await readAllBuckets(query, outputs, bucketMs, fromMs)) {
    const time = (bucket.ms - startMs) / 1000;
    if (series.time.at(-2) !== time) {
      addTime(time);
      addTime((bucket.ms + bucketMs / 2 - startMs) / 1000);
    }
    const values = series.values[bucket.name];
    values[values.length - 2] = bucket.minFirst ? bucket.min : bucket.max;
    values[values.length - 1] = bucket.minFirst ? bucket.max : bucket.min;
  }
  return series;
}
