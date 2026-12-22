import { randomUUID } from "node:crypto";
import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";

const START_MS = Date.parse("2026-11-09T15:00:00.000Z");
const runs: number[] = [];

/** A run of one minute, with no samples: notes need none. */
async function addRun(name: string) {
  const [{ id }] = await sql<{ id: number }[]>`
    insert into recordings ${sql({
      name,
      sha256: randomUUID(),
      started_at: new Date(START_MS).toISOString(),
      ended_at: new Date(START_MS + 60_000).toISOString(),
      gps_time: true,
      sample_count: 0,
    })}
    returning id
  `;
  runs.push(id);
  return id;
}

afterAll(async () => {
  await deleteRecordings(runs);
  await sql.end();
});

const api = testClient(app).api.notes;
const who = { team: "Suspension", author: "Sam" };

const addNote = (runId: number, text: string, at: number | null = 12.5) =>
  parseResponse(api.$post({ json: { ...who, runId, at, text } }));
const list = (query: { run?: string; team?: string; q?: string }) =>
  parseResponse(api.$get({ query }));
const textsOf = async (query: Parameters<typeof list>[0]) =>
  (await list(query)).map((note) => note.text);

test("keeps a note with its replies, and finds it by team and words", async () => {
  const runId = await addRun("notes_list.bin");
  const run = String(runId);
  const landing = await addNote(runId, "Hard landing off the jump");
  await addNote(runId, "Ran 100% of the loop", null);
  const reply = await parseResponse(
    api[":id"].replies.$post({
      param: { id: String(landing.id) },
      json: { text: "Two more clicks on the rear", team: "Drivers", author: "Alex" },
    }),
  );

  const notes = await list({ run });
  expect(notes.map((note) => note.text)).toEqual([
    "Ran 100% of the loop",
    "Hard landing off the jump",
  ]);
  expect(notes[1]).toMatchObject({
    at: 12.5,
    author: "Sam",
    run: { name: "notes_list.bin", gpsTime: true },
    replies: [{ id: reply.id, author: "Alex", at: null }],
  });
  // By its own words, by a reply's words or author, and with "%" and "_" as themselves.
  expect(await textsOf({ run, q: "LANDING" })).toEqual(["Hard landing off the jump"]);
  expect(await textsOf({ run, q: "clicks" })).toEqual(["Hard landing off the jump"]);
  expect(await textsOf({ run, q: "alex" })).toEqual(["Hard landing off the jump"]);
  expect(await textsOf({ run, q: "0%" })).toEqual(["Ran 100% of the loop"]);
  expect(await textsOf({ run, q: "_" })).toEqual([]);
  expect(await textsOf({ run, team: "Drivers" })).toEqual([]);
  expect((await textsOf({ team: "Suspension" })).length).toBeGreaterThanOrEqual(2);
});

test("edits a note, and deletes it with its replies", async () => {
  const runId = await addRun("notes_edit.bin");
  const note = await addNote(runId, "Soft in the rocks");
  const param = { id: String(note.id) };
  const reply = await parseResponse(
    api[":id"].replies.$post({ param, json: { ...who, text: "Agreed" } }),
  );
  // A reply takes no reply of its own, and no moment.
  const nested = await api[":id"].replies.$post({
    param: { id: String(reply.id) },
    json: { ...who, text: "No" },
  });
  expect(nested.status).toBe(404);
  const edited = await parseResponse(
    api[":id"].$put({ param: { id: String(reply.id) }, json: { ...who, at: 3, text: " Yes " } }),
  );
  expect(edited).toMatchObject({ text: "Yes", at: null });

  await parseResponse(api[":id"].$put({ param, json: { ...who, at: null, text: "Too soft" } }));
  expect(await list({ run: String(runId) })).toMatchObject([
    { text: "Too soft", at: null, replies: [{ text: "Yes" }] },
  ]);

  expect((await api[":id"].$delete({ param })).status).toBe(204);
  expect((await api[":id"].$delete({ param: { id: String(reply.id) } })).status).toBe(404);
  expect((await api[":id"].$put({ param, json: { ...who, at: null, text: "?" } })).status).toBe(
    404,
  );
});

test("refuses a moment outside the run, and text that is empty or very long", async () => {
  const runId = await addRun("notes_refused.bin");
  const post = async (json: { runId?: number; at?: number | null; text?: string }) => {
    const response = await api.$post({ json: { ...who, runId, at: 0, text: "Seen", ...json } });
    return [response.status, await response.json()];
  };
  expect(await post({ at: 60.001 })).toEqual([400, { error: "That is after the run ends" }]);
  expect(await post({ at: -1 })).toEqual([400, { error: "That is before the run starts" }]);
  expect(await post({ text: "  " })).toEqual([400, { error: "Write what you saw" }]);
  expect(await post({ text: "a".repeat(2001) })).toEqual([
    400,
    { error: "A note takes at most 2,000 characters" },
  ]);
  expect(await post({ text: "a".repeat(2_000_000) })).toMatchObject([400, {}]);
  expect(await post({ runId: 2_000_000_000 })).toEqual([404, { error: "No such recording" }]);
  expect((await post({ at: 60, text: "a".repeat(2000) }))[0]).toBe(201);

  const [kept] = await list({ run: String(runId) });
  const moved = await api[":id"].$put({
    param: { id: String(kept.id) },
    json: { ...who, at: 61, text: "Later" },
  });
  expect(moved.status).toBe(400);
});

test("deletes the notes with their run", async () => {
  const runId = await addRun("notes_gone.bin");
  const note = await addNote(runId, "Gone with the run");
  await parseResponse(
    api[":id"].replies.$post({ param: { id: String(note.id) }, json: { ...who, text: "Me too" } }),
  );
  await deleteRecordings([runId]);
  const [{ count }] = await sql<{ count: string }[]>`
    select count(*) from notes where recording_id = ${runId}
  `;
  expect(Number(count)).toBe(0);
});
