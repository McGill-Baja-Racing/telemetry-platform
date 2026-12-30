import { and, eq, gte, lt, min, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/index.ts";
import { insertRow, updateRow } from "../db/rows.ts";
import { recordings, samples, skippedLaps, trackLines } from "../db/schema.ts";
import { withTimes } from "../recordings/lookup.ts";
import { id, idParam, linePoints, seconds, validated } from "../requests.ts";

const lines = linePoints.min(1);
const linesBody = validated("json", z.object({ lines }));

const lapBody = validated("json", z.object({ from: seconds, to: seconds, skipped: z.boolean() }));

/** What a browser still keeps in `localStorage`, from before the server kept it. */
const browserBody = validated(
  "json",
  z.object({
    tracks: z.array(lines).max(1000),
    skipped: z.array(z.object({ run: id, at: z.array(seconds).max(1000) })).max(10_000),
  }),
);

const noTrack = { error: "No such track" };

function skippedAt(recordingId: number, startMs: number, at: number[]) {
  return at.map((second) => ({ recordingId, at: new Date(startMs + second * 1000) }));
}

/** Oldest first, so that one added later does not take over a track. */
export function readTracks() {
  return db
    .select()
    .from(trackLines)
    .where(eq(trackLines.found, false))
    .orderBy(trackLines.createdAt, trackLines.id);
}

/** For each run, a moment inside each skipped lap, in seconds from the start of the run. */
export async function readSkipped() {
  const moments = await db
    .select({
      run: skippedLaps.recordingId,
      at: sql<number>`extract(epoch from ${skippedLaps.at} - ${recordings.startedAt})::float8`,
    })
    .from(skippedLaps)
    .innerJoin(recordings, eq(recordings.id, skippedLaps.recordingId));
  const skipped: Record<string, number[]> = {};
  for (const { run, at } of moments) {
    skipped[run] ??= [];
    skipped[run].push(at);
  }
  return skipped;
}

export const trackRoutes = new Hono()
  .get("/", async (c) => c.json({ tracks: await readTracks(), skipped: await readSkipped() }))
  .post("/", linesBody, async (c) => c.json(await insertRow(trackLines, c.req.valid("json")), 201))
  .put("/:id", idParam, linesBody, async (c) => {
    const saved = await updateRow(trackLines, c.req.valid("param").id, c.req.valid("json"));
    return saved ? c.json(saved) : c.json(noTrack, 404);
  })
  .put("/skipped/:id", idParam, withTimes, lapBody, async (c) => {
    const { id } = c.req.valid("param");
    const { from, to, skipped } = c.req.valid("json");
    const { startMs } = c.var.times;
    await db.transaction(async (tx) => {
      // Every moment in the lap goes: moved lines can have put two in one.
      await tx
        .delete(skippedLaps)
        .where(
          and(
            eq(skippedLaps.recordingId, id),
            gte(skippedLaps.at, new Date(startMs + from * 1000)),
            lt(skippedLaps.at, new Date(startMs + to * 1000)),
          ),
        );
      if (!skipped) return;
      await tx.insert(skippedLaps).values(skippedAt(id, startMs, [(from + to) / 2]));
    });
    return c.body(null, 204);
  })
  .post("/browser", browserBody, async (c) => {
    const { tracks, skipped } = c.req.valid("json");
    await db.transaction(async (tx) => {
      if (tracks.length) await tx.insert(trackLines).values(tracks.map((lines) => ({ lines })));
      for (const { run, at } of skipped) {
        // A browser counted from the first sample of any kind, which `startedAt` may not be.
        const [{ first }] = await tx
          .select({ first: min(samples.time) })
          .from(samples)
          .where(eq(samples.recordingId, run));
        if (!first || at.length === 0) continue;
        await tx.insert(skippedLaps).values(skippedAt(run, first.getTime(), at));
      }
    });
    return c.body(null, 204);
  });
