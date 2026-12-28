import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { addRecording, deleteRecordings } from "../recordings/test-recordings.ts";

const ENGINE_RPM = 187;
const ACCEL_Z = 181;
const START_MS = Date.parse("2026-11-09T15:00:00.000Z");
let runIds: number[];

/** Two runs of 2 s, an hour apart, with engine RPM 10 times a second. */
beforeAll(async () => {
  const samples = Array.from({ length: 21 }, (_, i) => ({
    ms: i * 100,
    canId: ENGINE_RPM,
    value: 3000 + i,
  }));
  const landing = { ms: 1050, canId: ACCEL_Z, value: 4100 };
  runIds = [
    await addRecording({ name: "first.bin", startMs: START_MS, durationMs: 2000, samples }),
    await addRecording({
      name: "second.bin",
      startMs: START_MS + 3_600_000,
      durationMs: 2000,
      samples: [...samples, landing],
    }),
  ];
});

afterAll(async () => {
  await deleteRecordings(runIds);
  await sql.end();
});

const formats = testClient(app).api.exports.formats;

test("saves a format, exports runs with it, and deletes it", async () => {
  const unknown = await formats.$post({
    json: {
      name: "Engine",
      team: "Powertrain",
      columns: [{ signal: "nope", heading: "Nope" }],
      rows: { hz: 1 },
    },
  });
  expect(await unknown.json()).toEqual({ error: "Unknown signals: nope" });

  const json = {
    name: "Engine",
    team: "Powertrain",
    columns: [
      { signal: "time", heading: "Time (s)" },
      { signal: "engine_rpm", heading: "Engine RPM" },
    ],
    rows: { hz: 1 },
  };
  const format = await parseResponse(formats.$post({ json }));
  expect(await parseResponse(formats.$get())).toContainEqual(format);

  const response = await testClient(app).api.exports.csv.$get({
    query: { runs: runIds.join(","), format: String(format.id) },
  });
  expect(response.headers.get("content-disposition")).toBe(
    'attachment; filename="2_runs_engine.csv"',
  );
  expect(await response.text()).toBe(
    [
      "Run,Time (s),Engine RPM",
      "first.bin,0.000,3000",
      "first.bin,1.000,3010",
      "first.bin,2.000,3020",
      "second.bin,0.000,3000",
      "second.bin,1.000,3010",
      "second.bin,2.000,3020",
      "",
    ].join("\r\n"),
  );

  // Both kinds of computer, byte for byte: a byte order mark, then "," and "." or ";" and ",".
  const bytes = async (decimal: "." | ",") => {
    const query = { runs: String(runIds[0]), format: String(format.id), decimal };
    const file = await testClient(app).api.exports.csv.$get({ query });
    return Buffer.from(await file.arrayBuffer());
  };
  expect(await bytes(".")).toEqual(
    Buffer.from("\uFEFFTime (s),Engine RPM\r\n0.000,3000\r\n1.000,3010\r\n2.000,3020\r\n"),
  );
  expect(await bytes(",")).toEqual(
    Buffer.from("\uFEFFTime (s);Engine RPM\r\n0,000;3000\r\n1,000;3010\r\n2,000;3020\r\n"),
  );

  const removed = await formats[":id"].$delete({ param: { id: String(format.id) } });
  expect(removed.status).toBe(204);
});

test("exports every signal of a part of a run, in physical units", async () => {
  const query = { runs: String(runIds[1]), format: "all", from: "1", to: "1.1" };
  const response = await testClient(app).api.exports.csv.$get({ query });
  expect((await response.text()).split("\r\n").slice(1)).toEqual([
    "1.000,2026-11-09T16:00:01.000Z,engine_rpm,engine_node_5,3010,rpm",
    "1.050,2026-11-09T16:00:01.050Z,mpu_accel_z,mpu_node_3,4.1,g",
    "1.100,2026-11-09T16:00:01.100Z,engine_rpm,engine_node_5,3011,rpm",
    "",
  ]);
});

test("exports a sheet that nobody saved, and says what is wrong with one", async () => {
  const ask = (format: unknown) =>
    testClient(app).api.exports.csv.$get({
      query: { runs: String(runIds[0]), format: JSON.stringify(format), from: "0.5", to: "0.7" },
    });
  const sheet = {
    name: "On the charts",
    columns: [
      { signal: "time", heading: "Time (s)" },
      { signal: "engine_rpm", heading: 'Engine, "real"' },
    ],
    rows: { hz: 10 },
  };
  const response = await ask(sheet);
  expect(response.headers.get("content-disposition")).toBe(
    'attachment; filename="first_on_the_charts_0-1s.csv"',
  );
  expect(await response.text()).toBe(
    'Time (s),"Engine, ""real"""\r\n0.500,3005\r\n0.600,3006\r\n0.700,3007\r\n',
  );

  const refusal = async (format: unknown) => {
    const refused = await ask(format);
    return [refused.status, await refused.json()];
  };
  const [time] = sheet.columns;
  expect(await refusal({ ...sheet, columns: [time] })).toEqual([400, { error: "Add a signal" }]);
  expect(await refusal({ ...sheet, columns: [{ signal: "nope", heading: "Nope" }] })).toEqual([
    400,
    { error: "Unknown signals: nope" },
  ]);
  expect((await refusal("half a she"))[0]).toBe(400);
});

test("counts the readings of a signal, or of all, in runs or a part of one", async () => {
  const count = async (query: { runs: string; signal?: string; from?: string; to?: string }) =>
    parseResponse(testClient(app).api.exports.readings.$get({ query }));
  const both = runIds.join(",");
  const second = String(runIds[1]);
  expect(await count({ runs: both })).toEqual({ count: 43 });
  expect(await count({ runs: both, signal: "engine_rpm" })).toEqual({ count: 42 });
  expect(await count({ runs: second, from: "1", to: "1.1" })).toEqual({ count: 3 });

  const unknown = await testClient(app).api.exports.readings.$get({
    query: { runs: both, signal: "nope" },
  });
  expect(await unknown.json()).toEqual({ error: "Unknown signals: nope" });
});
