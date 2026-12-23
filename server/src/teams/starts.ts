import { sql } from "../db/index.ts";
import { CAN_ID_LATITUDE, CAN_ID_LONGITUDE } from "../recordings/track.ts";
import { divisorOf } from "../recordings/units.ts";
import { CAN_IDS, largest, type Moment, STOPPED_SPEED } from "./seconds.ts";

/** In km/h. */
const HALFWAY = 20;
const FULL = 30;
/** Seconds without a fix after which nothing says what the car did. */
const DROPOUT = 2;
/** Seconds. Slower than this, the driver was not trying. */
const SLOWEST = 10;

/** Two GPS fixes in a row, `at` and `atBefore` in seconds from the start of the run. */
export type Step = {
  run: number;
  at: number;
  speed: number;
  atBefore: number;
  speedBefore: number;
};

/** A standing start, up to 30 km/h, with the seconds to reach 20 and 30 km/h. */
export type Start = Moment & { to20: number; to30: number };

/** When the car went up through `speed` between two fixes, taking its speed-up as steady. */
function crossing({ at, speed, atBefore, speedBefore }: Step, limit: number) {
  if (speedBefore >= limit || speed < limit) return undefined;
  return atBefore + ((limit - speedBefore) / (speed - speedBefore)) * (at - atBefore);
}

/** The standing starts in the steps that go through one of the speeds, in time order. */
export function startsOf(steps: Step[]) {
  const starts: Start[] = [];
  let start: { run: number; from: number; halfway?: number } | undefined;
  for (const step of steps) {
    const { run, at, atBefore, speed } = step;
    if (start?.run !== run || speed < STOPPED_SPEED || at - atBefore > DROPOUT) start = undefined;
    if (at - atBefore > DROPOUT) continue;
    const left = crossing(step, STOPPED_SPEED);
    if (left !== undefined) start = { run, from: left };
    if (!start) continue;
    start.halfway ??= crossing(step, HALFWAY);
    const to = crossing(step, FULL);
    if (to === undefined || start.halfway === undefined) continue;
    const { from, halfway } = start;
    if (to - from <= SLOWEST) starts.push({ run, from, to, to20: halfway - from, to30: to - from });
    start = undefined;
  }
  return starts;
}

async function readSteps(runs: number[]) {
  return await sql<Step[]>`
    with fixes as (
      select recording_id, value as speed, lag(value) over run as before,
        extract(epoch from time - started_at)::float8 as at,
        extract(epoch from lag(time) over run - started_at)::float8 as at_before
      from samples join recordings on recordings.id = recording_id
      where recording_id in ${sql(runs)} and can_id = ${CAN_IDS.speed}
      window run as (partition by recording_id order by time)
    )
    select recording_id as run, at, speed, at_before as "atBefore", before as "speedBefore"
    from fixes
    where (before < ${STOPPED_SPEED}) <> (speed < ${STOPPED_SPEED}) or at - at_before > ${DROPOUT}
      or (before < ${HALFWAY} and speed >= ${HALFWAY}) or (before < ${FULL} and speed >= ${FULL})
    order by recording_id, at
  `;
}

/**
 * The usual engine speed during a start, from the AiM dash rather than the engine node, and where
 * the start was made, each null without a reading.
 */
async function readDuring({ run, from, to }: Start) {
  const ids = [CAN_IDS.aim, CAN_IDS.engine, CAN_ID_LATITUDE, CAN_ID_LONGITUDE];
  // The master logs 0, 0 without a fix, and a stopped engine says nothing.
  const rows = await sql<{ canId: number; median: number }[]>`
    select can_id as "canId", percentile_cont(0.5) within group (order by value) as median
    from samples join recordings on recordings.id = recording_id
    where recording_id = ${run} and can_id in ${sql(ids)} and value <> 0
      and time between started_at + ${from} * interval '1 second'
        and started_at + ${to} * interval '1 second'
    group by can_id
  `;
  const medians = new Map(rows.map(({ canId, median }) => [canId, median]));
  const degrees = (canId: number) => {
    const value = medians.get(canId);
    return value === undefined ? null : value / divisorOf(canId);
  };
  // The two sensors can disagree by hundreds of rpm: which one spoke is part of the reading.
  const engineFrom = (["aim", "engine"] as const).find((key) => medians.has(CAN_IDS[key]));
  return {
    engine: engineFrom ? (medians.get(CAN_IDS[engineFrom]) as number) : null,
    engineFrom: engineFrom ?? null,
    lat: degrees(CAN_ID_LATITUDE),
    lon: degrees(CAN_ID_LONGITUDE),
  };
}

/** The quickest standing starts of `runs`, the best first. */
export async function readStarts(runs: number[]) {
  const best = largest(startsOf(await readSteps(runs)), 10, ({ to30 }) => -to30);
  return Promise.all(best.map(async (start) => ({ ...start, ...(await readDuring(start)) })));
}
