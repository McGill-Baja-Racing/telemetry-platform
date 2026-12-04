import { randomUUID } from "node:crypto";
import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { writeSeconds } from "../recordings/import.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";

const ENGINE_RPM = 187;
const BEARING_RPM = 185;
const START_MS = Date.parse("2026-11-09T15:00:00.000Z");
let runId: number;

/** 2 s of engine RPM at 3000 then 3000 + 20 per tenth, and bearing RPM at 1000, 10 times a second. */
beforeAll(async () => {
  const [{ id }] = await sql<{ id: number }[]>`
    insert into recordings ${sql({
      name: "ratio.bin",
      sha256: randomUUID(),
      started_at: new Date(START_MS).toISOString(),
      ended_at: new Date(START_MS + 2000).toISOString(),
      gps_time: true,
      sample_count: 42,
    })}
    returning id
  `;
  runId = id;
  const samples = Array.from({ length: 21 }, (_, i) => [
    { canId: ENGINE_RPM, value: 3000 + 20 * i },
    { canId: BEARING_RPM, value: 1000 },
  ]).flatMap((pair, i) =>
    pair.map(({ canId, value }) => ({
      time: new Date(START_MS + i * 100).toISOString(),
      recording_id: id,
      can_id: canId,
      value,
    })),
  );
  await sql`insert into samples ${sql(samples)}`;
  await sql.begin((tx) => writeSeconds(tx, id));
});

afterAll(async () => {
  await sql`delete from formulas where name like 'test %'`;
  await deleteRecordings([runId]);
  await sql.end();
});

const api = testClient(app).api;
const param = () => ({ id: String(runId) });

function saveRatio() {
  return parseResponse(
    api.formulas.$post({
      json: {
        name: "test ratio",
        expression: "engine_rpm / bearing_rpm",
        units: "",
        team: "Powertrain",
      },
    }),
  );
}

test("tells why a formula cannot be saved", async () => {
  const json = {
    name: "test typo",
    expression: "engine_rpm / bearing_rmp",
    units: "",
    team: "Powertrain",
  };
  const typo = await api.formulas.$post({ json });
  expect(await typo.json()).toEqual({ error: "Unknown signals: bearing_rmp" });
  const unclosed = await api.formulas.$post({ json: { ...json, expression: "abs(engine_rpm" } });
  expect(await unclosed.json()).toEqual({ error: 'Missing ")"' });
  const samples = await api.recordings[":id"].samples.$get({
    param: param(),
    query: { signals: "calc_99999999999", points: "100" },
  });
  expect(await samples.json()).toEqual({ error: "Unknown signals: calc_99999999999" });
});

test("lists a formula with the runs that have its signals, and charts it", async () => {
  const formula = await saveRatio();
  const run = await parseResponse(api.recordings[":id"].$get({ param: param() }));
  expect(run.signals).toContainEqual({ name: formula.key, node: "calculated", units: "" });

  const samples = await parseResponse(
    api.recordings[":id"].samples.$get({
      param: param(),
      query: { signals: `engine_rpm,${formula.key}`, points: "100", from: "0", to: "0.25" },
    }),
  );
  expect(samples.time).toEqual([0, 0.1, 0.2]);
  expect(samples.values[formula.key]).toEqual([3, 3.02, 3.04]);

  const stats = await parseResponse(
    api.recordings[":id"].stats.$get({ param: param(), query: { signals: formula.key } }),
  );
  expect(stats[formula.key]).toEqual({ min: 3, max: 3.4, mean: expect.closeTo(3.2) });
});

test("buckets a calculated signal with the car's own when a range has too many samples", async () => {
  const formula = await saveRatio();
  const samples = await parseResponse(
    api.recordings[":id"].samples.$get({
      param: param(),
      query: { signals: `engine_rpm,${formula.key}`, points: "2" },
    }),
  );
  // One 3 s bucket from the whole second the run starts on: its lowest then highest value.
  expect(samples.bucket).toBe(3);
  expect(samples.time).toEqual([0, 1.5]);
  expect(samples.values.engine_rpm).toEqual([3000, 3400]);
  expect(samples.values[formula.key]).toEqual([3, 3.4]);
});

test("exports a formula in a format, and previews one as typed", async () => {
  const formula = await saveRatio();
  const format = await parseResponse(
    api.exports.formats.$post({
      json: {
        name: "test ratio",
        team: "Powertrain",
        columns: [
          { signal: "time", heading: "Time" },
          { signal: formula.key, heading: "Ratio" },
        ],
        rows: { hz: 5 },
      },
    }),
  );
  const csv = await api.exports.csv.$get({
    query: { runs: String(runId), format: String(format.id), from: "0", to: "0.5" },
  });
  expect(await csv.text()).toBe("Time,Ratio\r\n0.000,3\r\n0.200,3.04\r\n0.400,3.08\r\n");
  const perSample = await parseResponse(
    api.exports.formats.$post({
      json: {
        name: "test per ratio",
        team: "Powertrain",
        columns: [
          { signal: "time", heading: "Time" },
          { signal: "engine_rpm", heading: "Engine" },
          { signal: formula.key, heading: "Ratio" },
        ],
        rows: { signal: formula.key },
      },
    }),
  );
  const rows = await api.exports.csv.$get({
    query: { runs: String(runId), format: String(perSample.id), from: "0", to: "0.15" },
  });
  // Each row has the engine speed of its own millisecond, not the one before.
  expect(await rows.text()).toBe("Time,Engine,Ratio\r\n0.000,3000,3\r\n0.100,3020,3.02\r\n");
  await sql`delete from export_formats where id = ${perSample.id}`;

  const param = { id: String(formula.id) };
  const used = await api.formulas[":id"].$delete({ param });
  expect(await used.json()).toEqual({ error: "The export format test ratio uses it" });
  await sql`delete from export_formats where id = ${format.id}`;
  expect((await api.formulas[":id"].$delete({ param })).status).toBe(204);

  const preview = await parseResponse(
    api.formulas.preview.$get({
      query: { run: String(runId), expression: "derivative(engine_rpm)", points: "100" },
    }),
  );
  expect(preview.values.slice(0, 2)).toEqual([200, 200]);
});
