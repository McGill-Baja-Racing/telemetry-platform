import { randomUUID } from "node:crypto";
import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";

const START_MS = Date.parse("2026-11-08T17:00:00.000Z");
const runs: number[] = [];

/** A run of ten minutes that starts `late` seconds after its first sample. */
async function addRun(name: string, late = 0) {
  const startedAt = START_MS + late * 1000;
  const [{ id }] = await sql<{ id: number }[]>`
    insert into recordings ${sql({
      name,
      sha256: randomUUID(),
      started_at: new Date(startedAt).toISOString(),
      ended_at: new Date(startedAt + 600_000).toISOString(),
      gps_time: true,
      sample_count: 1,
    })}
    returning id
  `;
  await sql`
    insert into samples (time, recording_id, can_id, value)
    values (${new Date(START_MS).toISOString()}, ${id}, 224, 0)
  `;
  runs.push(id);
  return id;
}

afterAll(async () => {
  await deleteRecordings(runs);
  // Not those of the other tests, which run at the same time.
  await sql`delete from track_lines where (lines->0->>'lat')::float in (${start.lat}, ${sector.lat})`;
  await sql.end();
});

const api = testClient(app).api.tracks;
const list = () => parseResponse(api.$get());
const start = { lat: 45.524, lon: -73.422 };
const sector = { lat: 45.523, lon: -73.423 };

const skip = (run: number, from: number, to: number, skipped = true) =>
  api.skipped[":id"].$put({ param: { id: String(run) }, json: { from, to, skipped } });
const skippedIn = async (run: number) => (await list()).skipped[run] ?? [];

test("keeps the lines of each track, oldest first, where the last save wins", async () => {
  const first = await parseResponse(api.$post({ json: { lines: [start] } }));
  const second = await parseResponse(api.$post({ json: { lines: [sector] } }));
  if ("error" in first || "error" in second) throw new Error("not saved");
  const moved = { param: { id: String(first.id) }, json: { lines: [start, sector] } };
  expect((await api[":id"].$put(moved)).status).toBe(200);

  const ids = [first.id, second.id];
  const own = async () => (await list()).tracks.filter((track) => ids.includes(track.id));
  expect(await own()).toMatchObject([
    { id: first.id, lines: [start, sector] },
    { id: second.id, lines: [sector] },
  ]);
  // A track made on the other server arrives with a later id, and can still be the older one.
  await sql`update track_lines set created_at = created_at - interval '1 day'
    where id = ${second.id}`;
  expect((await own()).map((track) => track.id)).toEqual([second.id, first.id]);
  const gone = { param: { id: "2000000000" }, json: { lines: [start] } };
  expect((await api[":id"].$put(gone)).status).toBe(404);
  expect((await api.$post({ json: { lines: [] } })).status).toBe(400);
});

test("skips a lap for everyone, and counts it again", async () => {
  const run = await addRun("skips.bin");
  await skip(run, 10, 70);
  await skip(run, 10, 70);
  await skip(run, 70, 130);
  expect(new Set(await skippedIn(run))).toEqual(new Set([40, 100]));

  // A line moved, and one lap now holds both marks: counting it again removes them.
  await skip(run, 30, 130, false);
  expect(await skippedIn(run)).toEqual([]);
  expect((await skip(2_000_000_000, 10, 70)).status).toBe(404);
});

test("keeps a skipped lap on the same samples when the start of the run moves", async () => {
  const run = await addRun("moved.bin");
  await skip(run, 100, 160);
  await sql`
    update recordings set started_at = started_at + interval '20 seconds' where id = ${run}
  `;
  expect(await skippedIn(run)).toEqual([110]);
});

test("takes over what a browser kept, counted from the run's first sample", async () => {
  const run = await addRun("browser.bin", 20);
  const older = await parseResponse(api.$post({ json: { lines: [start] } }));
  if ("error" in older) throw new Error("not saved");
  const kept = {
    json: {
      tracks: [[sector]],
      skipped: [
        { run, at: [110] },
        { run: 2_000_000_000, at: [5] },
      ],
    },
  };
  expect((await api.browser.$post(kept)).status).toBe(204);
  expect((await api.browser.$post(kept)).status).toBe(204);

  // 110 s from the first sample is 90 s into a run that starts 20 s after it.
  // Sent twice, as when an answer is lost: the second mark of a lap changes nothing.
  expect(new Set(await skippedIn(run))).toEqual(new Set([90]));
  // Added after the track already there, which therefore still wins.
  const { tracks } = await list();
  expect(tracks.at(-1)?.lines).toEqual([sector]);
  expect(tracks.at(-1)?.id).toBeGreaterThan(older.id);
  expect(tracks.find((track) => track.id === older.id)?.lines).toEqual([start]);
});
