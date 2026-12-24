import { randomUUID } from "node:crypto";
import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { FRAMES } from "../health/test-frames.ts";
import { CAN_IDS } from "../teams/seconds.ts";
import { writeSeconds } from "./import.ts";
import { deleteRecordings } from "./test-recordings.ts";

/** Far ahead, so that the runs are the latest whatever else the database holds. */
const START_MS = Date.parse("2098-01-01T12:00:00.000Z");
const { recordings, teams, diagnostics } = testClient(app).api;
let first: number;
let earlier: number;
let later: number;

/** 10 s at 20 km/h, with a node's status, so that every list has the run. */
async function record(startMs: number, status: number) {
  const [{ id }] = await sql<{ id: number }[]>`
    insert into recordings ${sql({
      name: "short.bin",
      sha256: randomUUID(),
      started_at: new Date(startMs).toISOString(),
      ended_at: new Date(startMs + 10_000).toISOString(),
      gps_time: true,
      sample_count: 2,
    })}
    returning id
  `;
  const sample = { time: new Date(startMs).toISOString(), recording_id: id };
  await sql`
    insert into samples ${sql([
      { ...sample, can_id: CAN_IDS.speed, value: 20 },
      { ...sample, can_id: 0xd0, value: status | 0 },
    ])}
  `;
  await sql.begin((tx) => writeSeconds(tx, id));
  return id;
}

beforeAll(async () => {
  first = await record(START_MS, FRAMES.statusOk);
  earlier = await record(START_MS + 60_000, FRAMES.statusBad);
  later = await record(START_MS + 120_000, FRAMES.statusOk);
});

afterAll(async () => {
  await deleteRecordings([first, earlier, later]);
  await sql.end();
});

const put = (runs: number[], archived: boolean) =>
  recordings.archived.$put({ json: { runs, archived } });

/** What each list, then the run itself, says of it. */
async function archivedIn(id: number) {
  const lists = await Promise.all([
    parseResponse(recordings.$get()),
    parseResponse(teams.runs.$get()),
    parseResponse(diagnostics.$get()),
  ]);
  const run = await parseResponse(recordings[":id"].$get({ param: { id: String(id) } }));
  return [...lists.map((list) => list.find((each) => each.id === id)?.archived), run.archived];
}

test("runs are archived together in every list, and brought back as they were", async () => {
  const read = async () =>
    (await parseResponse(recordings.$get())).filter(({ id }) => id === later);
  const before = await read();
  expect(await archivedIn(later)).toEqual([false, false, false, false]);

  expect((await put([earlier, later], true)).status).toBe(204);
  expect((await put([later], true)).status).toBe(204);
  expect(await archivedIn(earlier)).toEqual([true, true, true, true]);
  expect(await archivedIn(later)).toEqual([true, true, true, true]);
  expect(await sql`select from samples where recording_id = ${later}`).toHaveLength(2);

  await put([later], false);
  expect(await archivedIn(earlier)).toEqual([true, true, true, true]);
  expect(await read()).toEqual(before);
});

test("an archived run does not count in how long a node has been so, except for itself", async () => {
  const streak = async (id: number) => {
    const param = { id: String(id) };
    return (await parseResponse(diagnostics[":id"].streaks.$get({ param })))[0].runs;
  };
  await put([earlier], false);
  expect(await streak(later)).toBe(1);
  await put([earlier], true);
  expect(await streak(later)).toBeGreaterThan(1);
  expect(await streak(earlier)).toBe(1);
});

test("refuses no run at all, and one that does not exist", async () => {
  expect((await put([], true)).status).toBe(400);
  expect((await put([2_000_000_000], true)).status).toBe(404);
});
