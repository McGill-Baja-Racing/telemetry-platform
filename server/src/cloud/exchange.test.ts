import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { type HttpBindings, serve } from "@hono/node-server";
import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { AppType } from "../app.ts";
import { prepare } from "../db/test-database.ts";

const START_MS = Date.parse("2026-11-09T15:00:00.000Z");
const who = { team: "Suspension", author: "Sam" };

/** The app with a database of its own, as if on another computer. */
async function startServer(name: string) {
  const url = process.env.DATABASE_URL?.replace(/_test$/, `_${name}_test`) ?? "";
  await prepare(url);
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", url);
  const { app } = await import("../app.ts");
  const { sql } = await import("../db/index.ts");
  const { exchangeSavedWork, waitingChanges } = await import("./exchange.ts");
  vi.unstubAllEnvs();
  const api = testClient<AppType>(app).api;
  const saved = async () =>
    (await parseResponse(api["saved-work"].$get())).toSorted((a, b) => a.uid.localeCompare(b.uid));
  return { app, sql, api, saved, exchangeSavedWork, waitingChanges };
}

type Server = Awaited<ReturnType<typeof startServer>>;
let laptop: Server;
let online: Server;
let web: ReturnType<typeof serve>;
let cloud: Parameters<Server["exchangeSavedWork"]>[0];
const isSending = ({ incoming }: HttpBindings) =>
  incoming.method === "POST" && incoming.url === "/api/saved-work";
/** What becomes of the laptop's next requests: `answer` does the online server's work. */
let connection = (answer: () => Promise<Response>, _: HttpBindings) => answer();

beforeAll(async () => {
  laptop = await startServer("laptop");
  online = await startServer("online");
  // Never the id of the same formula on the laptop.
  await online.sql`alter table formulas alter column id restart with 1000000`;
  web = serve({
    port: 0,
    fetch: (request, env) =>
      connection(async () => online.app.fetch(request), env as HttpBindings) as Promise<Response>,
  });
  if (!web.listening) await once(web, "listening");
  const { port } = web.address() as AddressInfo;
  cloud = { url: `http://localhost:${port}`, password: "", isCarBusy: () => false };
});

const tables = [
  "recordings",
  "formulas",
  "export_formats",
  "track_lines",
  "cars",
  "signal_names",
  "team_views",
];
beforeEach(async () => {
  for (const { sql } of [laptop, online]) {
    for (const table of [...tables, "saved_work"]) await sql`delete from ${sql(table)}`;
  }
});

afterAll(async () => {
  web.close();
  await Promise.all([laptop.sql.end(), online.sql.end()]);
});

const exchange = () => laptop.exchangeSavedWork(cloud);

async function addRun({ sql }: Server, sha256: string) {
  const [{ id }] = await sql<{ id: number }[]>`
    insert into recordings ${sql({
      name: "log.bin",
      sha256,
      started_at: new Date(START_MS).toISOString(),
      ended_at: new Date(START_MS + 60_000).toISOString(),
      gps_time: true,
      sample_count: 0,
    })}
    returning id
  `;
  return id;
}

/** The same run on both servers, under another id. */
async function addRunToBoth() {
  const sha256 = randomUUID();
  await addRun(online, randomUUID());
  return { here: await addRun(laptop, sha256), there: await addRun(online, sha256) };
}

const addNote = ({ api }: Server, runId: number, text: string) =>
  parseResponse(api.notes.$post({ json: { ...who, runId, at: 12.5, text } }));
const edit = ({ api }: Server, id: number, text: string) =>
  parseResponse(
    api.notes[":id"].$put({ param: { id: `${id}` }, json: { ...who, at: 12.5, text } }),
  );
const reply = ({ api }: Server, id: number, text: string) =>
  parseResponse(api.notes[":id"].replies.$post({ param: { id: `${id}` }, json: { ...who, text } }));
const remove = ({ api }: Server, id: number) =>
  api.notes[":id"].$delete({ param: { id: `${id}` } });
const notesOf = ({ api }: Server) => parseResponse(api.notes.$get({ query: {} }));
const setDriver = ({ api }: Server, run: number, driver: string) =>
  parseResponse(api.teams.drivers[":id"].$patch({ param: { id: `${run}` }, json: { driver } }));
const rename = ({ api }: Server, run: number, name: string) =>
  parseResponse(api.recordings[":id"].$patch({ param: { id: `${run}` }, json: { name } }));
const addFormula = ({ api }: Server, name: string) =>
  parseResponse(
    api.formulas.$post({
      json: { name, expression: "engine_rpm / bearing_rpm", units: "", team: "Powertrain" },
    }),
  );
const addFormat = ({ api }: Server, signal: string) =>
  parseResponse(
    api.exports.formats.$post({
      json: {
        name: "Ratio",
        team: "Powertrain",
        columns: [{ signal, heading: signal }],
        rows: { signal },
      },
    }),
  );

/** One note that both servers have settled on, and its id on each. */
async function sharedNote() {
  const run = await addRunToBoth();
  const note = await addNote(laptop, run.here, "Rear shock bottoms out");
  await exchange();
  const [copy] = await notesOf(online);
  return { run, here: note.id, there: copy.id };
}

const textsOf = async (server: Server) =>
  (await notesOf(server)).map(({ text, replies }) => [text, ...replies.map((each) => each.text)]);

async function expectSame() {
  expect(await laptop.saved()).toEqual(await online.saved());
  expect(laptop.waitingChanges()).toBe(0);
}

test("everything saved on one server reaches the other, once", async () => {
  const run = await addRunToBoth();
  await addFormula(online, "Made at home");
  const formula = await addFormula(laptop, "Gear ratio");
  await addFormat(laptop, formula.key);
  const note = await addNote(laptop, run.here, "Rear shock bottoms out");
  await reply(laptop, note.id, "Two clicks more");
  await setDriver(laptop, run.here, "Remy");
  await rename(online, run.there, "endurance.bin");
  await exchange();
  await expectSame();

  const [noteThere] = await notesOf(online);
  expect(noteThere).toMatchObject({ recordingId: run.there, createdAt: note.createdAt, ...who });
  expect(await textsOf(online)).toEqual([["Rear shock bottoms out", "Two clicks more"]]);
  const ratio = (await parseResponse(online.api.formulas.$get())).find(
    ({ name }) => name === "Gear ratio",
  );
  expect(ratio?.key).not.toBe(formula.key);
  // The heading is what someone typed, even when it reads as a signal.
  expect(await parseResponse(online.api.exports.formats.$get())).toMatchObject([
    { columns: [{ signal: ratio?.key, heading: formula.key }], rows: { signal: ratio?.key } },
  ]);
  const [renamed] = await laptop.sql`select name, driver from recordings where id = ${run.here}`;
  expect(renamed).toEqual({ name: "endurance.bin", driver: "Remy" });

  await reply(online, noteThere.id, "Seen, thanks");
  await exchange();
  expect((await textsOf(laptop))[0]).toContain("Seen, thanks");

  const before = await online.saved();
  await exchange();
  const answers: number[] = [];
  connection = async (answer) => {
    const response = await answer();
    answers.push(response.status);
    return response;
  };
  await exchange();
  connection = (answer) => answer();
  // The sign-in, then nothing new to read: a phone's connection must not carry it all each time.
  expect(answers).toEqual([204, 304]);
  await expectSame();
  expect(await online.saved()).toEqual(before);
});

test("a cut before or after the online server's work leaves no duplicate", async () => {
  const run = await addRunToBoth();
  await addNote(laptop, run.here, "Rear shock bottoms out");
  connection = (answer, bindings) => {
    if (!isSending(bindings)) return answer();
    bindings.incoming.destroy();
    return new Promise(() => {});
  };
  await expect(exchange()).rejects.toThrow();
  expect(await textsOf(online)).toEqual([]);
  expect(laptop.waitingChanges()).toBe(1);

  connection = async (answer, bindings) => {
    const response = await answer();
    if (isSending(bindings)) bindings.outgoing.destroy();
    return response;
  };
  await expect(exchange()).rejects.toThrow();
  expect(await textsOf(online)).toEqual([["Rear shock bottoms out"]]);

  connection = (answer) => answer();
  await exchange();
  await expectSame();
  expect(await textsOf(online)).toEqual([["Rear shock bottoms out"]]);
});

test("a note changed on both servers is kept twice, a driver is the last one typed", async () => {
  const { run, here, there } = await sharedNote();
  await edit(online, there, "Changed at home");
  await setDriver(online, run.there, "Alex");
  await sleep(5);
  await edit(laptop, here, "Changed at the track");
  await setDriver(laptop, run.here, "Remy");

  // Cut once the laptop has decided: it must not keep the other note a second time.
  connection = async (answer, bindings) =>
    isSending(bindings) ? new Response("Cut", { status: 502 }) : answer();
  await expect(exchange()).rejects.toThrow("502");
  connection = (answer) => answer();

  await exchange();
  await expectSame();
  expect((await textsOf(online)).flat().sort()).toEqual([
    "Changed at home",
    "Changed at the track",
  ]);
  expect((await notesOf(online)).find(({ id }) => id === there)?.text).toBe("Changed at the track");
  const drivers = await online.sql`select driver from recordings where id = ${run.there}`;
  expect(drivers).toEqual([{ driver: "Remy" }]);
});

test("a note changed online while the laptop sends its own is not overwritten", async () => {
  const { here, there } = await sharedNote();
  await edit(laptop, here, "Changed at the track");
  connection = async (answer, bindings) => {
    if (isSending(bindings)) await edit(online, there, "Changed at home");
    return answer();
  };
  await exchange();
  connection = (answer) => answer();
  expect(await textsOf(online)).toEqual([["Changed at home"]]);

  await exchange();
  await expectSame();
  expect((await textsOf(online)).flat().sort()).toEqual([
    "Changed at home",
    "Changed at the track",
  ]);
});

test("a deletion goes through, unless the other server changed or answered the note", async () => {
  const { run, there } = await sharedNote();
  await remove(online, there);
  await exchange();
  expect(await textsOf(laptop)).toEqual([]);
  await expectSame();

  const texts = ["Changed later", "Answered later", "Answered at the track"];
  for (const text of texts) await addNote(laptop, run.here, text);
  await exchange();
  const idOf = async (server: Server, text: string) =>
    (await notesOf(server)).find((note) => note.text === text)?.id ?? 0;
  await edit(online, await idOf(online, "Changed later"), "Changed at home");
  await reply(online, await idOf(online, "Answered later"), "At home");
  await reply(laptop, await idOf(laptop, "Answered at the track"), "Here");
  await sleep(5);
  await remove(laptop, await idOf(laptop, "Changed later"));
  await remove(laptop, await idOf(laptop, "Answered later"));
  await remove(online, await idOf(online, "Answered at the track"));

  await exchange();
  await expectSame();
  expect((await textsOf(laptop)).sort()).toEqual([
    ["Answered at the track", "Here"],
    ["Answered later", "At home"],
    ["Changed at home"],
  ]);
});

test("a formula deleted here stays when a new format uses it online", async () => {
  const { id } = await addFormula(laptop, "Gear ratio");
  await exchange();
  const [formula] = await parseResponse(online.api.formulas.$get());
  await addFormat(online, formula.key);
  await sleep(5);
  await laptop.api.formulas[":id"].$delete({ param: { id: `${id}` } });

  await exchange();
  await expectSame();
  const [kept] = await parseResponse(laptop.api.formulas.$get());
  const [format] = await parseResponse(laptop.api.exports.formats.$get());
  expect(format.columns[0].signal).toBe(kept.key);
});

test("both servers use the same start line and skip the same laps", async () => {
  const run = await addRunToBoth();
  const skip = ({ api }: Server, id: number, from: number, skipped: boolean) =>
    api.tracks.skipped[":id"].$put({
      param: { id: `${id}` },
      json: { from, to: from + 10, skipped },
    });
  const read = ({ api }: Server) => parseResponse(api.tracks.$get());
  const linesOf = async (server: Server) => (await read(server)).tracks.map(({ lines }) => lines);
  const older = [{ lat: 45.5, lon: -73.6 }];
  const newer = [{ lat: 45.6, lon: -73.6 }];
  await laptop.api.tracks.$post({ json: { lines: older } });
  await sleep(5);
  await online.api.tracks.$post({ json: { lines: newer } });
  await skip(laptop, run.here, 10, true);
  await skip(online, run.there, 10, true);
  await skip(online, run.there, 30, true);
  await exchange();
  await expectSame();
  expect(await linesOf(laptop)).toEqual([older, newer]);
  expect(await linesOf(online)).toEqual([older, newer]);
  expect(new Set((await read(laptop)).skipped[run.here])).toEqual(new Set([15, 35]));

  await skip(laptop, run.here, 10, false);
  await exchange();
  await expectSame();
  expect((await read(online)).skipped[run.there]).toEqual([35]);

  // One found is shared too, and stays apart from those the team placed.
  const found = [{ lat: 45.7, lon: -73.6 }];
  await laptop.sql`
    insert into track_lines (lines, found) values (${JSON.stringify(found)}, true)
  `;
  await exchange();
  await expectSame();
  expect(await online.sql`select lines from track_lines where found`).toEqual([{ lines: found }]);
  expect(await linesOf(online)).toEqual([older, newer]);
});

test("both servers archive the same runs, and the last decision wins", async () => {
  const sha256 = randomUUID();
  const run = await addRunToBoth();
  const alone = await addRun(laptop, sha256);
  const archive = ({ api }: Server, archived: boolean, ...runs: number[]) =>
    api.recordings.archived.$put({ json: { runs, archived } });
  const archivedOn = async ({ api }: Server) =>
    (await parseResponse(api.recordings.$get())).flatMap(({ id, archived }) =>
      archived ? id : [],
    );
  await archive(laptop, true, run.here, alone);
  await exchange();
  expect(await archivedOn(online)).toEqual([run.there]);
  // The other one waits for its run.
  expect(laptop.waitingChanges()).toBe(1);
  const aloneThere = await addRun(online, sha256);
  await exchange();
  await expectSame();
  expect(await archivedOn(online)).toContain(aloneThere);

  await archive(online, false, run.there);
  await exchange();
  await expectSame();
  expect(await archivedOn(laptop)).toEqual([alone]);

  // Archived at the track, then again and brought back at home, before they meet.
  await archive(laptop, true, run.here);
  await archive(online, true, run.there);
  await sleep(5);
  await archive(online, false, run.there);
  await exchange();
  await expectSame();
  expect(await archivedOn(laptop)).toEqual([alone]);
  expect(await archivedOn(online)).toEqual([aloneThere]);

  await archive(online, false, aloneThere);
  await sleep(5);
  await archive(laptop, false, alone);
  await archive(laptop, true, alone);
  await exchange();
  await expectSame();
  expect(await archivedOn(online)).toEqual([aloneThere]);
});

test("both servers know the same cars, names of signals and team views", async () => {
  const next = { number: "", name: "2027 car", since: "2027-05-01" };
  const car = await parseResponse(laptop.api.cars.$post({ json: next }));
  const hub = { key: "hub_temp_fl", chart: "Hub temperature", digits: 1 };
  // Named on both before they meet: one name stays, not two.
  await laptop.api.views.names.$put({ json: { ...hub, label: "Hub" } });
  await sleep(5);
  await online.api.views.names.$put({ json: { ...hub, label: "Front left hub" } });
  await addFormula(online, "Made at home");
  const ratio = await addFormula(laptop, "Gear ratio");
  const gone = await addFormula(laptop, "Deleted later");
  const charts = { "Gear ratio": { smoothing: 2 } };
  const signals = [ratio.key, "engine_rpm", gone.key];
  await laptop.api.views.teams.$put({ json: { key: "Powertrain", signals, charts } });
  await laptop.api.formulas[":id"].$delete({ param: { id: `${gone.id}` } });
  await exchange();

  expect(laptop.waitingChanges()).toBe(0);
  expect(await parseResponse(online.api.cars.$get())).toMatchObject([next]);
  const views = ({ api }: Server) => parseResponse(api.views.$get());
  for (const server of [laptop, online]) {
    expect((await views(server)).names).toMatchObject([{ ...hub, label: "Front left hub" }]);
  }
  const there = (await parseResponse(online.api.formulas.$get())).find(
    ({ name }) => name === ratio.name,
  );
  expect(there?.key).not.toBe(ratio.key);
  expect((await views(online)).teams).toMatchObject([
    { key: "Powertrain", signals: [there?.key, "engine_rpm"], charts },
  ]);

  const param = { id: `${car.id}` };
  await laptop.api.cars[":id"].$put({ param, json: { ...next, number: "31" } });
  await online.api.views.names.$put({
    json: { key: hub.key, label: null, chart: null, digits: null },
  });
  await exchange();
  expect(await parseResponse(online.api.cars.$get())).toMatchObject([{ ...next, number: "31" }]);
  expect((await views(laptop)).names).toEqual([]);
});

test("an online server put back from an old backup gets the rest again", async () => {
  await sharedNote();
  await online.sql`delete from notes`;
  await online.sql`delete from saved_work`;
  await exchange();
  await expectSame();
  expect(await textsOf(online)).toEqual([["Rear shock bottoms out"]]);
});

test("a note waits for its run, and everything waits while the car is busy", async () => {
  const sha256 = randomUUID();
  await addNote(laptop, await addRun(laptop, sha256), "Rear shock bottoms out");
  await exchange();
  expect(await textsOf(online)).toEqual([]);
  expect(laptop.waitingChanges()).toBe(1);

  await addRun(online, sha256);
  await laptop.exchangeSavedWork({ ...cloud, isCarBusy: () => true });
  expect(await textsOf(online)).toEqual([]);
  await exchange();
  await expectSame();
  expect(await textsOf(online)).toEqual([["Rear shock bottoms out"]]);
});

test("one bad item does not hold the others", async () => {
  const thing = { version: 1, replaces: 0 };
  const values = { name: "Bad", units: "", team: "Brakes" };
  const json = [
    { ...thing, kind: "formulas", uid: "a", content: { ...values, expression: "newer(1" } },
    { ...thing, kind: "unknown", uid: "b", content: {} },
    { ...thing, kind: "formulas", uid: "c", content: { ...values, expression: "engine_rpm" } },
  ];
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const accepted = await parseResponse(online.api["saved-work"].$post({ json }));
  expect(accepted).toEqual([{ kind: "formulas", uid: "c", version: 1 }]);
  expect(errors).toHaveBeenCalledTimes(2);
  errors.mockRestore();
});
