import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { addRecording, deleteRecordings } from "../recordings/test-recordings.ts";
import { FRAMES } from "./test-frames.ts";

/** Far ahead, so that the run is among the latest whatever else the database holds. */
const START_MS = Date.parse("2099-01-01T12:00:00.000Z");
const HOURS_MS = 4 * 3_600_000;
const run = testClient(app).api.diagnostics;

const logged = (frames: { s: number; canId: number; word: number }[]) =>
  frames.map(({ s, canId, word }) => ({ ms: s * 1000, canId, value: word | 0 }));

let recordingId: number;
let longId: number;

beforeAll(async () => {
  recordingId = await addRecording({
    startMs: START_MS,
    durationMs: 10_000,
    samples: logged([
      { s: -8, canId: 0xe0, word: FRAMES.sensorRead },
      { s: 1, canId: 0xd0, word: FRAMES.statusOk },
      { s: 2, canId: 0xd0, word: FRAMES.statusOk },
      { s: 3, canId: 0xe0, word: FRAMES.dropped },
      { s: 4, canId: 0xe0, word: FRAMES.dropped },
      { s: 5, canId: 0xf0, word: FRAMES.diagnostics },
    ]),
  });
  longId = await addRecording({
    startMs: START_MS - 2 * HOURS_MS,
    durationMs: HOURS_MS,
    samples: logged([
      { s: -8, canId: 0xe0, word: FRAMES.dropped },
      { s: 1, canId: 0xd0, word: FRAMES.statusOk },
      { s: 5, canId: 0xe0, word: FRAMES.dropped },
      { s: 100, canId: 0xd0, word: FRAMES.statusBad },
      { s: 7200, canId: 0xd0, word: FRAMES.statusOk },
    ]),
  });
});

afterAll(async () => {
  await deleteRecordings([recordingId, longId]);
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

test("a long run keeps what happened before it apart, and its timeline has its steps", async () => {
  const report = await parseResponse(run[":id"].$get({ param: { id: String(longId) } }));
  const lost = report.problems.find(({ title }) => title === "Readings lost");
  expect(lost).toMatchObject({ count: 511, from: 5, to: 5 });
  expect(report.nodes[0].timeline).toEqual([
    { from: 0, to: 60, level: "ok" },
    { from: 60, to: 120, level: "failing" },
    { from: 7200, to: 7260, level: "ok" },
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
