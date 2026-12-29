import { eq, inArray } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { db, sql } from "../db/index.ts";
import { recordings, signals } from "../db/schema.ts";

export const notFound = { error: "No such run" };

export const dated = {
  name: recordings.name,
  startedAt: recordings.startedAt,
  endedAt: recordings.endedAt,
  gpsTime: recordings.gpsTime,
  importedAt: recordings.importedAt,
};

export type Times = { startMs: number; endMs: number };

export function timesOf(run: { startedAt: Date; endedAt: Date }): Times {
  return { startMs: run.startedAt.getTime(), endMs: run.endedAt.getTime() };
}

export async function recordingTimes(id: number) {
  const [run] = await db
    .select({ startedAt: recordings.startedAt, endedAt: recordings.endedAt })
    .from(recordings)
    .where(eq(recordings.id, id));
  return run && timesOf(run);
}

/** Goes after `idParam`, which checks the id. */
export const withTimes = createMiddleware<{ Variables: { times: Times } }>(async (c, next) => {
  const times = await recordingTimes(Number(c.req.param("id")));
  if (!times) return c.json(notFound, 404);
  c.set("times", times);
  await next();
});

/** `from` and `to` are in seconds from the start of the run. */
export function msRange(times: Times, from: number, to: number | undefined) {
  return {
    fromMs: Math.floor(times.startMs + from * 1000),
    toMs: to === undefined ? times.endMs : Math.ceil(times.startMs + to * 1000),
  };
}

export async function canIdsOf(names: string[]) {
  const rows = await db
    .select({ canId: signals.canId, name: signals.name })
    .from(signals)
    .where(inArray(signals.name, names));
  const canIds = new Map(rows.map((row) => [row.name, row.canId]));
  const unknown = names.filter((name) => !canIds.has(name));
  return { canIds, error: unknown.length > 0 ? `Unknown signals: ${unknown.join(", ")}` : null };
}

export const instant = (ms: number) => sql`${new Date(ms).toISOString()}::timestamptz`;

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
