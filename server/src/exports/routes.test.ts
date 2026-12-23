import { randomUUID } from "node:crypto";
import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";

const ENGINE_RPM = 187;
const START_MS = Date.parse("2026-11-09T15:00:00.000Z");
let runIds: number[];

/** Two runs of 2 s, an hour apart, with engine RPM 10 times a second. */
beforeAll(async () => {
  runIds = [];
  for (const [index, name] of ["first.bin", "second.bin"].entries()) {
    const startMs = START_MS + index * 3_600_000;
    const [{ id }] = await sql<{ id: number }[]>`
      insert into recordings ${sql({
        name,
        sha256: randomUUID(),
        started_at: new Date(startMs).toISOString(),
        ended_at: new Date(startMs + 2000).toISOString(),
        gps_time: true,
        sample_count: 21,
      })}
      returning id
    `;
    const samples = Array.from({ length: 21 }, (_, i) => ({
      time: new Date(startMs + i * 100).toISOString(),
      recording_id: id,
      can_id: ENGINE_RPM,
      value: 3000 + i,
    }));
    await sql`insert into samples ${sql(samples)}`;
    runIds.push(id);
  }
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
