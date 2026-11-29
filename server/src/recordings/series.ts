import { sql } from "../db/index.ts";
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
  fromMs: number;
  toMs: number;
  points: number;
};

type Bucket = { ms: number; can_id: number; min: number; max: number; min_first: boolean };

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
function readBuckets(query: Query, bucketMs: number) {
  const bySecond = bucketMs % 1000 === 0;
  const fromMs = bySecond ? Math.floor(query.fromMs / 1000) * 1000 : query.fromMs;
  const aggregates = bySecond
    ? sql`min(min) as min, max(max) as max,
        case when first(time, min) = last(time, max) then first(min_first, min)
          else first(time, min) < last(time, max) end as min_first`
    : sql`min(value) as min, max(value) as max,
        first(time, value) <= last(time, value) as min_first`;
  return sql<Bucket[]>`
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

/**
 * The samples between `fromMs` and `toMs`. When there are too many to send, `points` times instead:
 * each bucket of time keeps its lowest and highest value per signal, in the order they happened, so
 * a one-sample peak such as a hard landing still shows.
 */
export async function readSeries(query: Query): Promise<Series> {
  const { startMs, signals, points } = query;
  const series: Series = {
    time: [],
    values: Object.fromEntries([...signals.values()].map((name) => [name, []])),
    bucket: null,
  };
  const valuesOf = (canId: number) => series.values[signals.get(canId) as string];
  const addTime = (time: number) => {
    series.time.push(time);
    for (const values of Object.values(series.values)) values.push(null);
  };

  const most = Math.min(points * RAW_PER_POINT, RAW_MOST);
  const raw = await sql<{ ms: number; can_id: number; value: number }[]>`
    select (extract(epoch from time) * 1000)::float8 as ms, can_id, value
    from samples where ${inRange(query, query.fromMs)}
    limit ${most + 1}
  `;
  if (raw.length <= most) {
    for (const sample of raw.sort((a, b) => a.ms - b.ms)) {
      const time = (sample.ms - startMs) / 1000;
      const values = valuesOf(sample.can_id);
      // Two samples of a signal at the same millisecond get a time each.
      if (series.time.at(-1) !== time || values.at(-1) !== null) addTime(time);
      values[values.length - 1] = sample.value / divisorOf(sample.can_id);
    }
    return series;
  }

  // Whole milliseconds, rounded up so that a sample at `toMs` still falls in the last bucket, and
  // whole seconds from a second up.
  const exactMs = Math.floor((query.toMs - query.fromMs) / Math.floor(points / 2)) + 1;
  const bucketMs = exactMs < 1000 ? exactMs : Math.ceil(exactMs / 1000) * 1000;
  series.bucket = bucketMs / 1000;
  for (const bucket of await readBuckets(query, bucketMs)) {
    const time = (bucket.ms - startMs) / 1000;
    if (series.time.at(-2) !== time) {
      addTime(time);
      addTime((bucket.ms + bucketMs / 2 - startMs) / 1000);
    }
    const values = valuesOf(bucket.can_id);
    const [min, max] = [bucket.min, bucket.max].map((value) => value / divisorOf(bucket.can_id));
    values[values.length - 2] = bucket.min_first ? min : max;
    values[values.length - 1] = bucket.min_first ? max : min;
  }
  return series;
}
