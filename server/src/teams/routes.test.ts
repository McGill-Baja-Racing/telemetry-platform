import { randomUUID } from "node:crypto";
import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { writeSeconds } from "../recordings/import.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";
import { CAN_ID_LATITUDE, CAN_ID_LONGITUDE } from "../recordings/track.ts";
import { CAN_IDS } from "./seconds.ts";

const START_MS = Date.parse("2026-11-09T15:00:00.250Z");
const client = testClient(app);
let id: number;

/** 10 s at 5 Hz: stopped for 2 s, then up to 32 km/h by 8 km/h a second, with the engine on. */
beforeAll(async () => {
  const samples = Array.from({ length: 51 }, (_, i) => i * 200).flatMap((ms) => {
    const time = new Date(START_MS + ms).toISOString();
    const speed = Math.min(32, Math.max(0, ms - 2000) / 125);
    return [
      { time, can_id: CAN_IDS.speed, value: speed },
      { time, can_id: CAN_IDS.engine, value: 3000 },
      { time, can_id: CAN_ID_LATITUDE, value: 455_000_000 },
      { time, can_id: CAN_ID_LONGITUDE, value: -736_000_000 },
    ];
  });
  [{ id }] = await sql<{ id: number }[]>`
    insert into recordings ${sql({
      name: "start.bin",
      sha256: randomUUID(),
      started_at: new Date(START_MS).toISOString(),
      ended_at: new Date(START_MS + 10_000).toISOString(),
      gps_time: true,
      sample_count: samples.length,
    })}
    returning id
  `;
  await sql`insert into samples ${sql(samples.map((row) => ({ ...row, recording_id: id })))}`;
  await sql.begin((tx) => writeSeconds(tx, id));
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
    brakes: false,
    suspension: false,
  });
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
