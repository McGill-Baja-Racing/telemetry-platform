import { desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { db, sql } from "../db/index.ts";
import { recordings, signals } from "../db/schema.ts";
import { idParam, notFound } from "../recordings/routes.ts";
import { EVENT_COUNT_MAX } from "./decode.ts";
import { buildReport, type Frame } from "./report.ts";

/** The runs the Car page lists. */
const LATEST_RUNS = 30;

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

async function signalNames() {
  const rows = await db.select({ canId: signals.canId, name: signals.name }).from(signals);
  return new Map(rows.map((row) => [row.canId, row.name]));
}

export const diagnosticsRoutes = new Hono()
  /**
   * The last runs to arrive, and what failed in each. Not by their start: without GPS time, it is
   * in 1970, and these are often the runs with a problem to look at.
   */
  .get("/", async (c) => {
    const runs = await db.select().from(recordings).orderBy(desc(recordings.id)).limit(LATEST_RUNS);
    if (runs.length === 0) return c.json([]);
    const ids = runs.map((run) => run.id);
    const read = Map.groupBy(await readFrames(ids, "1 day"), (frame) => frame.recordingId);
    const names = await signalNames();
    return c.json(
      runs.map((run) => {
        const { firmware, problems } = buildReport(read.get(run.id) ?? [], timesOf(run), names);
        return {
          ...run,
          firmware,
          problems: problems.map(({ nodes, tone, title }) => ({ nodes, tone, title })),
        };
      }),
    );
  })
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
  });
