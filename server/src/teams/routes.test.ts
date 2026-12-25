import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { CAN_ID_LATITUDE, CAN_ID_LONGITUDE } from "../master/log-format.ts";
import { addRecording, deleteRecordings } from "../recordings/test-recordings.ts";
import { CAN_IDS } from "./seconds.ts";

const START_MS = Date.parse("2026-11-09T15:00:00.250Z");
const client = testClient(app);
let id: number;

/**
 * 10 s at 5 Hz: stopped for 2 s, then up to 32 km/h by 8 km/h a second, with the engine on. At 8 s,
 * a braking and a landing.
 */
beforeAll(async () => {
  const samples = Array.from({ length: 51 }, (_, i) => i * 200).flatMap((ms) => [
    { ms, canId: CAN_IDS.speed, value: Math.min(32, Math.max(0, ms - 2000) / 125) },
    { ms, canId: CAN_IDS.engine, value: 3000 },
    { ms, canId: CAN_ID_LATITUDE, value: 455_000_000 },
    { ms, canId: CAN_ID_LONGITUDE, value: -736_000_000 },
    { ms, canId: CAN_IDS.frontBrake, value: ms === 8000 ? 600 : 5 },
    { ms, canId: CAN_IDS.rearBrake, value: ms === 8000 ? 300 : 5 },
    { ms, canId: CAN_IDS.accelZ, value: ms === 8000 ? 4100 : 1000 },
  ]);
  id = await addRecording({ name: "start.bin", startMs: START_MS, durationMs: 10_000, samples });
});

afterAll(async () => {
  await deleteRecordings([id]);
  await sql.end();
});

test("a run that drove is listed with the teams it has something for", async () => {
  const runs = await (await client.api.teams.runs.$get()).json();
  expect(runs.find((run) => run.id === id)).toMatchObject({
    name: "start.bin",
    startedAt: "2026-11-09T15:00:00.250Z",
    powertrain: true,
    brakes: true,
    suspension: true,
  });
});

test("brakings are in psi and hits in g", async () => {
  const query = { runs: String(id) };
  const { count, hardest } = await parseResponse(client.api.teams.brakes.$get({ query }));
  expect(count).toBe(1);
  expect(hardest).toMatchObject([{ run: id, front: 600, rear: 300, ratio: 0.5 }]);
  const { hits } = await parseResponse(client.api.teams.suspension.$get({ query }));
  expect(hits[0]).toMatchObject({ run: id, x: null, y: null, z: 4.1 });
});

test("a standing start is read from the GPS fixes, with the engine speed", async () => {
  const { starts, speeds, gearing } = await parseResponse(
    client.api.teams.powertrain.$get({ query: { runs: String(id) } }),
  );
  expect(starts).toHaveLength(1);
  expect(starts[0].from).toBeCloseTo(2.375);
  expect(starts[0].to20).toBeCloseTo(2.125);
  expect(starts[0].to30).toBeCloseTo(3.375);
  expect(starts[0]).toMatchObject({ engine: 3000, engineFrom: "engine", lat: 45.5, lon: -73.6 });
  expect(speeds).toMatchObject([{ run: id, topSpeed: 32 }]);
  expect(gearing.runs).toMatchObject([{ engineFrom: "engine", engine: 3000 }]);
});

test("a driver is typed, spelled again from the list, and taken out", async () => {
  const type = (driver: string, run = id) =>
    client.api.teams.drivers[":id"].$patch({ param: { id: String(run) }, json: { driver } });
  const read = async () =>
    (await client.api.teams.drivers.$get({ query: { runs: String(id) } })).json();

  expect(await (await type("  Remy ")).json()).toEqual({ run: id, driver: "Remy" });
  expect(await read()).toMatchObject({ runs: [{ run: id, driver: "Remy" }], names: ["Remy"] });
  await type("");
  expect(await read()).toMatchObject({ runs: [{ driver: null }], names: [] });
  expect((await type("Remy", 2_000_000_000)).status).toBe(404);
});
