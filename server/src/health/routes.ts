import { and, between, eq, inArray, sql as raw } from "drizzle-orm";
import { Hono } from "hono";
import { db, sql } from "../db/index.ts";
import { recordings, sampleSeconds, signals } from "../db/schema.ts";
import { readArchived } from "../recordings/archive.ts";
import { idParam, notFound } from "../recordings/routes.ts";
import { CURRENT_STATUS, EVENT_COUNT_MAX, EVENT_ID, STATUS_ID } from "./decode.ts";
import { buildReport, type Frame } from "./report.ts";

/** Runs read to say for how long a node has been in trouble. */
const LOOK_BACK = 10;

/**
 * The health frames of runs, one row per node, content and `bucket` of time. The IDs and masks are
 * `app_protocol.h`'s: statuses from 208, events from 224, diagnostics 240 to 248. Of an event, the
 * low 17 bits say what happened and the top 9 how often; of diagnostics, the top 16 are the resets.
 */
function readFrames(recordingIds: number[], bucket: string) {
  return sql<(Frame & { recordingId: number })[]>`
    select recording_id as "recordingId", can_id as "canId", word::float8 as word,
      sum(count)::int as count, bool_or(count = ${EVENT_COUNT_MAX}) as capped, count(*)::int as frames,
      (extract(epoch from min(time)) * 1000)::float8 as "firstMs",
      (extract(epoch from max(time)) * 1000)::float8 as "lastMs"
    from (
      select recording_id, can_id, time,
        case
          when can_id < 224 then raw
          when can_id < 240 then raw & 131071
          else raw & 4294901760
        end as word,
        case when can_id between 224 and 239 then raw >> 23 else 0 end as count
      from (
        select recording_id, can_id, time, value::bigint & 4294967295 as raw
        from samples
        where recording_id in ${sql(recordingIds)} and can_id between 208 and 248
      ) frames
    ) keyed
    group by recording_id, can_id, word, time_bucket(${bucket}::interval, time)
  `;
}

function timesOf(run: { startedAt: Date; endedAt: Date }) {
  return { startMs: run.startedAt.getTime(), endMs: run.endedAt.getTime() };
}

/** Without GPS time a run starts in 1970, so its import dates it. */
const datedAt = (run: { gpsTime: boolean; startedAt: Date; importedAt: Date }) =>
  (run.gpsTime ? run.startedAt : run.importedAt).getTime();

async function readableRuns() {
  const readable = db
    .selectDistinct({ id: sampleSeconds.recordingId })
    .from(sampleSeconds)
    .where(
      and(
        between(sampleSeconds.canId, STATUS_ID, EVENT_ID - 1),
        raw`${sampleSeconds.max}::bigint & ${raw.raw(String(CURRENT_STATUS))} <> 0`,
      ),
    );
  const runs = await db.select().from(recordings).where(inArray(recordings.id, readable));
  const archived = await readArchived();
  return runs
    .map((run) => ({ ...run, archived: archived.has(run.id) }))
    .toSorted((a, b) => datedAt(b) - datedAt(a));
}

async function signalNames() {
  const rows = await db.select({ canId: signals.canId, name: signals.name }).from(signals);
  return new Map(rows.map((row) => [row.canId, row.name]));
}

export const diagnosticsRoutes = new Hono()
  /** The runs whose health frames can be read, newest first. */
  .get("/", async (c) => c.json(await readableRuns()))
  /** One run: how each node did over it, and what failed. */
  .get("/:id", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const [run] = await db.select().from(recordings).where(eq(recordings.id, id));
    if (!run) return c.json(notFound, 404);
    const [frames, names, recorded] = await Promise.all([
      readFrames([id], "1 second"),
      signalNames(),
      sql<{ canId: number }[]>`
        select distinct can_id as "canId" from sample_seconds where recording_id = ${id}
      `,
    ]);
    const canIds = recorded.map((row) => row.canId);
    return c.json({ run, ...buildReport(frames, timesOf(run), names, canIds) });
  })
  /** For how many runs each node has been as it was in this one, up to `LOOK_BACK`. */
  .get("/:id/streaks", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const readable = (await readableRuns()).filter((run) => run.id === id || !run.archived);
    const at = readable.findIndex((run) => run.id === id);
    if (at < 0) return c.json(notFound, 404);
    const runs = readable.slice(at, at + LOOK_BACK);
    const ids = runs.map((run) => run.id);
    const read = Map.groupBy(await readFrames(ids, "1 day"), (frame) => frame.recordingId);
    const states = runs.map((run) => {
      const { nodes } = buildReport(read.get(run.id) ?? [], timesOf(run), new Map());
      return new Map(nodes.map(({ node, state }) => [node, state]));
    });
    return c.json(
      [...states[0]].map(([node, state]) => {
        const change = states.findIndex((run) => run.get(node) !== state);
        return { node, runs: change < 0 ? states.length : change };
      }),
    );
  });
