import { sql } from "../db/index.ts";
import { readArchived } from "../recordings/archive.ts";
import { DRIVING_SPEED, STOPPED_SPEED } from "../recordings/track.ts";
import { PRESSED } from "./brakes.ts";
import { CAN_IDS, isDriving, type Second, type SignalKey } from "./seconds.ts";
import { ACCELERATIONS, POT_TOP, SHOCKS } from "./suspension.ts";

const idsOf = (keys: readonly SignalKey[]) => sql(keys.map((key) => CAN_IDS[key]));

/**
 * The runs of every test day in which the car drove, oldest first, and which teams' sensors gave
 * something in each. A sensor that only ever read its resting value did not.
 */
export async function readTeamRuns() {
  const has = (keys: readonly SignalKey[], condition: ReturnType<typeof sql>) =>
    sql`coalesce(bool_or(${condition}) filter (where can_id in ${idsOf(keys)}), false)`;
  const runs = await sql<
    {
      id: number;
      name: string;
      startedAt: string;
      suspension: boolean;
      powertrain: boolean;
      brakes: boolean;
    }[]
  >`
    with ranges as (
      select recording_id, can_id, min(min) as low, max(max) as high
      from sample_seconds
      where can_id in ${sql(Object.values(CAN_IDS))}
      group by 1, 2
    )
    select id, name, started_at as "startedAt",
      ${has(SHOCKS, sql`low >= 0 and high > low and high <= ${POT_TOP}`)}
        or ${has(ACCELERATIONS, sql`high > low`)} as suspension,
      ${has(["engine", "aim"], sql`high > 0`)} as powertrain,
      ${has(["frontBrake", "rearBrake"], sql`high > ${PRESSED}`)} as brakes
    from ranges join recordings on id = recording_id
    where gps_time
    group by id
    having max(high) filter (where can_id = ${CAN_IDS.speed}) >= ${DRIVING_SPEED}
    order by started_at
  `;
  const archived = await readArchived();
  return runs.map((run) => ({
    ...run,
    // Postgres writes "2026-11-08 18:56:21+00", which not every browser reads.
    startedAt: new Date(run.startedAt).toISOString(),
    archived: archived.has(run.id),
  }));
}

/** The top speed of each run, when, and the seconds the car was moving. */
export function speedsOf(seconds: Second[]) {
  return [...Map.groupBy(seconds, ({ run }) => run)].flatMap(([run, list]) => {
    const moving = list.filter(({ speed }) => speed && speed.max >= STOPPED_SPEED);
    if (!list.some(isDriving)) return [];
    const topSpeed = Math.max(...moving.map(({ speed }) => speed?.max ?? 0));
    const at = moving.find(({ speed }) => speed?.max === topSpeed)?.at ?? 0;
    return [{ run, topSpeed, from: at, to: at + 1, moving: moving.length }];
  });
}
