import { randomUUID } from "node:crypto";
import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { writeSeconds } from "../recordings/import.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";
import { FRAMES } from "./test-frames.ts";

/** Far ahead, so that the run is among the latest whatever else the database holds. */
const START_MS = Date.parse("2099-01-01T12:00:00.000Z");
const run = testClient(app).api.diagnostics;

let recordingId: number;

beforeAll(async () => {
  [{ id: recordingId }] = await sql<{ id: number }[]>`
    insert into recordings ${sql({
      name: "health.bin",
      sha256: randomUUID(),
      started_at: new Date(START_MS).toISOString(),
      ended_at: new Date(START_MS + 10_000).toISOString(),
      gps_time: true,
      sample_count: 0,
    })}
    returning id
  `;
  // A log stores the payload as a signed int32.
  const frames = [
    { s: -8, canId: 0xe0, word: FRAMES.sensorRead },
    { s: 1, canId: 0xd0, word: FRAMES.statusOk },
    { s: 2, canId: 0xd0, word: FRAMES.statusOk },
    { s: 3, canId: 0xe0, word: FRAMES.dropped },
    { s: 4, canId: 0xe0, word: FRAMES.dropped },
    { s: 5, canId: 0xf0, word: FRAMES.diagnostics },
  ];
  await sql`
    insert into samples ${sql(
      frames.map(({ s, canId, word }) => ({
        time: new Date(START_MS + s * 1000).toISOString(),
        recording_id: recordingId,
        can_id: canId,
        value: word | 0,
      })),
    )}
  `;
  await sql.begin((tx) => writeSeconds(tx, recordingId));
});

afterAll(async () => {
  await deleteRecordings([recordingId]);
  await sql.end();
});

test("a run's problems come from its frames, grouped by the database", async () => {
  const report = await parseResponse(run[":id"].$get({ param: { id: String(recordingId) } }));
  expect(report.nodes).toMatchObject([{ node: "master", state: "warning" }]);
  expect(report.problems).toMatchObject([
    { title: "Readings lost", count: 1022, atLeast: true, from: 3, to: 4 },
    { title: "Sensor reads failed before the run", count: 7, from: null },
    { title: "Restarted before the run", count: 4, from: null },
  ]);
});

test("a run with readable health is listed, with how long its nodes have been so", async () => {
  // Other tests import runs at the same time.
  expect((await parseResponse(run.$get())).map(({ id }) => id)).toContain(recordingId);
  const param = { id: String(recordingId) };
  expect(await parseResponse(run[":id"].streaks.$get({ param }))).toEqual([
    { node: "master", runs: expect.any(Number) },
  ]);
});

test("an unknown run is a 404", async () => {
  const response = await run[":id"].$get({ param: { id: "0" } });
  expect(response.status).toBe(404);
});
