import { createHash, randomInt } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseResponse } from "hono/client";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { record, utc } from "../master/test-logs.ts";
import { transitFile } from "../recordings/transit.ts";
import type { Cloud } from "./online.ts";
import { type Server, startServers } from "./test-servers.ts";

const FIX_MS = Date.parse("2026-11-09T15:00:00.000Z");
const RPM = 0x0b1;
const GPS_SPEED = 0x700;
const HEALTH = 0x0e0;

let laptop: Server;
let online: Server;
let cloud: Cloud;
let connection: Awaited<ReturnType<typeof startServers>>["connection"];
let close: () => Promise<void>;
let folder: string;

beforeAll(async () => {
  ({ laptop, online, cloud, connection, close } = await startServers("runs_"));
  folder = await mkdtemp(join(tmpdir(), "runs-test-"));
});

beforeEach(async () => {
  connection.restore();
  for (const { sql } of [laptop, online]) {
    for (const table of ["samples", "sample_seconds"]) await sql`truncate ${sql(table)}`;
    for (const table of ["recordings", "signals"]) await sql`delete from ${sql(table)}`;
  }
});

afterAll(async () => {
  await close();
  await rm(folder, { recursive: true });
});

const exchange = () => laptop.exchangeRuns(cloud);
const waiting = async () => {
  const { toSend, toFetch } = await parseResponse(laptop.api.collector.$get());
  return { toSend, toFetch };
};

/** Imports a log as the car would give it, and gives the hash that names its run everywhere. */
async function collect(server: Server, name: string, records: Buffer[], companion = utc()) {
  const path = join(folder, name);
  const bytes = Buffer.concat([companion, ...records]);
  await writeFile(path, bytes);
  const info = { name: `rpm_on_${name}`, node: "engine_node_5", units: "rpm" };
  const signals = new Map([[RPM, info]]);
  await server.importRecording({ name, path, utcBytes: companion.length, signals });
  return createHash("sha256").update(bytes).digest("hex");
}

/** Too random to compress, so that a cut falls in the middle of what is sent. */
const longLog = () =>
  Array.from({ length: 200_000 }, (_, i) => record(RPM, i + 1, randomInt(2 ** 31)));

/** All that a server has of its runs, but for ids. */
async function contentOf({ sql }: Server) {
  const runs = await sql`
    select sha256, name, started_at, ended_at, gps_time, sample_count, imported_at
    from recordings order by sha256
  `;
  const samples = await sql`
    select sha256, can_id, time, value from samples join recordings on id = recording_id
    order by sha256, can_id, time, value
  `;
  const seconds = await sql`
    select sha256, can_id, time, min, max, min_first
    from sample_seconds join recordings on id = recording_id order by sha256, can_id, time
  `;
  return { runs: [...runs], samples: [...samples], seconds: [...seconds] };
}

async function expectSame() {
  expect(await contentOf(laptop)).toEqual(await contentOf(online));
  expect(await waiting()).toEqual({ toSend: 0, toFetch: 0 });
}

test("every run reaches the other server whole, once", async () => {
  // Health events from before the run, hundredths of km/h, a negative value, a time that goes back.
  const collected = await collect(
    laptop,
    "track.bin",
    [
      record(HEALTH, 300, 0x00800c0e),
      record(RPM, 1000, 1500),
      record(GPS_SPEED, 1000, 3017),
      record(RPM, 2500, -1600),
      record(RPM, 2400, randomInt(2 ** 31)),
    ],
    utc(0, 0, FIX_MS),
  );
  const imported = await collect(online, "home.bin", [record(RPM, 800, randomInt(2 ** 31))]);
  expect(await waiting()).toEqual({ toSend: 1, toFetch: 0 });
  await laptop.exchangeRuns({ ...cloud, isCarBusy: () => true });
  expect((await contentOf(online)).runs).toHaveLength(1);

  await exchange();
  await expectSame();
  const { runs, samples } = await contentOf(online);
  expect(runs.map(({ sha256 }) => sha256)).toEqual([collected, imported].sort());
  expect(runs.find(({ sha256 }) => sha256 === collected)).toMatchObject({
    name: "track.bin",
    started_at: "2026-11-09 15:00:00+00",
    ended_at: "2026-11-09 15:00:01.5+00",
    gps_time: true,
    sample_count: 5,
  });
  expect(samples).toContainEqual({
    sha256: collected,
    can_id: GPS_SPEED,
    time: "2026-11-09 15:00:00+00",
    value: 30.17,
  });
  expect(runs.find(({ sha256 }) => sha256 === imported)).toMatchObject({
    started_at: "1970-01-01 00:00:00.8+00",
    gps_time: false,
  });
  // The laptop's names come from the car: they replace the ones online, never the reverse.
  for (const { sql } of [laptop, online])
    expect(await sql`select name from signals where can_id = ${RPM}`).toEqual([
      { name: "rpm_on_track.bin" },
    ]);

  await exchange();
  const answers: number[] = [];
  connection.current = async (answer) => {
    const response = await answer();
    answers.push(response.status);
    return response;
  };
  await exchange();
  // The sign-in, then nothing new to read: a phone's connection must not carry the list each time.
  expect(answers).toEqual([204, 304]);
});

test("a laptop without any run gets those online, with the names of their signals", async () => {
  await collect(online, "older.bin", [record(RPM, 1, randomInt(2 ** 31))]);
  await exchange();
  await expectSame();
  expect(await laptop.sql`select name from signals`).toEqual([{ name: "rpm_on_older.bin" }]);
});

/** The first bytes of `body`, then the connection is lost. */
function cutShort(body: ReadableStream<Uint8Array> | null, connection: { destroy: () => void }) {
  const start = async function* () {
    for await (const chunk of body ?? []) {
      yield chunk.subarray(0, 1000);
      // The other side reads them first.
      await sleep(20);
      connection.destroy();
      throw new Error("The connection is lost");
    }
  };
  return ReadableStream.from(start());
}

/** Loses the connection during the first transfer, and tells where in the log each one started. */
function cutFirstTransfer() {
  const starts: number[] = [];
  connection.current = async (answer, { incoming, outgoing }, request) => {
    const from = new URL(request.url).searchParams.get("from");
    if (from === null) return answer();
    starts.push(Number(from));
    if (starts.length > 1) return answer();
    if (request.method === "GET") {
      const { body } = await answer();
      return new Response(cutShort(body, outgoing));
    }
    const { url, method } = request;
    const body = cutShort(request.body, incoming);
    return answer(new Request(url, { method, body, duplex: "half" }));
  };
  return starts;
}

test("sends only the rest after a cut", async () => {
  await collect(laptop, "long.bin", longLog());
  const starts = cutFirstTransfer();
  await expect(exchange()).rejects.toThrow();
  expect((await contentOf(online)).runs).toEqual([]);
  expect(await waiting()).toEqual({ toSend: 1, toFetch: 0 });

  await exchange();
  expect(starts).toEqual([0, 1000]);
  await expectSame();
});

test("fetches only the rest after a cut", async () => {
  await collect(online, "long.bin", longLog());
  const starts = cutFirstTransfer();
  await expect(exchange()).rejects.toThrow();
  expect((await contentOf(laptop)).runs).toEqual([]);
  expect(await waiting()).toEqual({ toSend: 0, toFetch: 1 });

  await exchange();
  expect(starts).toEqual([0, 1000]);
  await expectSame();
});

test("starts again when the pieces do not match, without holding the other runs", async () => {
  const sha256 = await collect(online, "long.bin", longLog());
  await collect(online, "other.bin", [record(RPM, 1, randomInt(2 ** 31))]);
  await collect(online, "last.bin", longLog());
  await writeFile(await transitFile(sha256), Buffer.alloc(1000, 1));
  await expect(exchange()).rejects.toThrow("long.bin was not imported");
  expect((await contentOf(laptop)).runs).toHaveLength(2);
  expect(await waiting()).toEqual({ toSend: 0, toFetch: 1 });

  await exchange();
  await expectSame();
});
