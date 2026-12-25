import { and, between, eq, inArray, sql as raw } from "drizzle-orm";
import { Hono } from "hono";
import { db, sql } from "../db/index.ts";
import { recordings, sampleSeconds, signals } from "../db/schema.ts";
import { readArchived } from "../recordings/archive.ts";
import { notFound, timesOf } from "../recordings/lookup.ts";
import { idParam } from "../requests.ts";
import {
  CURRENT_STATUS,
  DIAGNOSTICS_ID,
  EVENT_COUNT_MAX,
  EVENT_COUNT_SHIFT,
  EVENT_ID,
  EVENT_KIND_BITS,
  NODES,
  RESET_BITS,
  STATUS_ID,
} from "./decode.ts";
import { buildReport, type Frame, timelineStepMs } from "./report.ts";

const LOOK_BACK = 10;
const DAY_MS = 86_400_000;

/** Events are few, and when each happened matters: their bucket is a second. */
function readFrames(recordingIds: number[], bucketMs: number) {
  const isEvent = sql`can_id between ${EVENT_ID} and ${DIAGNOSTICS_ID - 1}`;
  return sql<(Frame & { recordingId: number })[]>`
    select recording_id as "recordingId", can_id as "canId", word::float8 as word,
      sum(count)::int as count, bool_or(count = ${EVENT_COUNT_MAX}) as capped, count(*)::int as frames,
      (extract(epoch from min(time)) * 1000)::float8 as "firstMs",
      (extract(epoch from max(time)) * 1000)::float8 as "lastMs"
    from (
      select recording_id, can_id, time,
        case
          when can_id < ${EVENT_ID} then raw
          when can_id < ${DIAGNOSTICS_ID} then raw & ${EVENT_KIND_BITS}
          else raw & ${RESET_BITS}
        end as word,
        ${isEvent} as is_event,
        case when ${isEvent} then raw >> ${EVENT_COUNT_SHIFT} else 0 end as count
      from (
        select recording_id, can_id, time, value::bigint & 4294967295 as raw
        from samples
        where recording_id in ${sql(recordingIds)} and can_id between ${STATUS_ID} and ${DIAGNOSTICS_ID + NODES.length - 1}
      ) frames
    ) keyed
    group by recording_id, can_id, word, time_bucket(
      case when is_event then 1000 else ${bucketMs}::float8 end * interval '1 millisecond', time
    )
  `;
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
  .get("/", async (c) => c.json(await readableRuns()))
  .get("/:id", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const [run] = await db.select().from(recordings).where(eq(recordings.id, id));
    if (!run) return c.json(notFound, 404);
    const times = timesOf(run);
    const [frames, names, recorded] = await Promise.all([
      readFrames([id], timelineStepMs(times)),
      signalNames(),
      sql<{ canId: number }[]>`
        select distinct can_id as "canId" from sample_seconds where recording_id = ${id}
      `,
    ]);
    const canIds = recorded.map((row) => row.canId);
    return c.json({ run, ...buildReport(frames, times, names, canIds) });
  })
  .get("/:id/streaks", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const readable = (await readableRuns()).filter((run) => run.id === id || !run.archived);
    const at = readable.findIndex((run) => run.id === id);
    if (at < 0) return c.json(notFound, 404);
    const runs = readable.slice(at, at + LOOK_BACK);
    const ids = runs.map((run) => run.id);
    const read = Map.groupBy(await readFrames(ids, DAY_MS), (frame) => frame.recordingId);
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
