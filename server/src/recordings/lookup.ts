import { eq, inArray } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { db, sql } from "../db/index.ts";
import { recordings, signals } from "../db/schema.ts";

export const notFound = { error: "No such recording" };

/** `importedAt` is the only date of a run without GPS time. */
export const dated = {
  name: recordings.name,
  startedAt: recordings.startedAt,
  endedAt: recordings.endedAt,
  gpsTime: recordings.gpsTime,
  importedAt: recordings.importedAt,
};

export type Times = { startMs: number; endMs: number };

/** The `Times` of a run as the database gives it. */
export function timesOf(run: { startedAt: Date; endedAt: Date }): Times {
  return { startMs: run.startedAt.getTime(), endMs: run.endedAt.getTime() };
}

/** When a run starts and ends, or undefined if there is none with this `id`. */
export async function recordingTimes(id: number) {
  const [run] = await db
    .select({ startedAt: recordings.startedAt, endedAt: recordings.endedAt })
    .from(recordings)
    .where(eq(recordings.id, id));
  return run && timesOf(run);
}

/** After `idParam`: a 404 for a run that does not exist, else its times in `c.var.times`. */
export const withTimes = createMiddleware<{ Variables: { times: Times } }>(async (c, next) => {
  const times = await recordingTimes(Number(c.req.param("id")));
  if (!times) return c.json(notFound, 404);
  c.set("times", times);
  await next();
});

/** A part of a run asked for in seconds from its start, in milliseconds since 1970. */
export function msRange(times: Times, from: number, to: number | undefined) {
  return {
    fromMs: Math.floor(times.startMs + from * 1000),
    toMs: to === undefined ? times.endMs : Math.ceil(times.startMs + to * 1000),
  };
}

/** The CAN ID of each signal name, or an error naming the unknown ones. */
export async function canIdsOf(names: string[]) {
  const rows = await db
    .select({ canId: signals.canId, name: signals.name })
    .from(signals)
    .where(inArray(signals.name, names));
  const canIds = new Map(rows.map((row) => [row.name, row.canId]));
  const unknown = names.filter((name) => !canIds.has(name));
  return { canIds, error: unknown.length > 0 ? `Unknown signals: ${unknown.join(", ")}` : null };
}

/** A moment as SQL. */
export const instant = (ms: number) => sql`${new Date(ms).toISOString()}::timestamptz`;

/** The condition for a run's samples between two times, of every signal when `canIds` is null. */
export function samplesBetween(
  recordingId: number,
  canIds: number[] | null,
  fromMs: number,
  toMs: number,
) {
  return sql`
    recording_id = ${recordingId} ${canIds ? sql`and can_id in ${sql(canIds)}` : sql``}
    and time between ${instant(fromMs)} and ${instant(toMs)}
  `;
}
