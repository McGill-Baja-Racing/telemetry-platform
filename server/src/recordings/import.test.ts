import { randomInt, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { db, sql } from "../db/index.ts";
import { recordings, sampleSeconds, samples, signals } from "../db/schema.ts";
import { record, utc } from "../master/test-logs.ts";
import { importRecording } from "./import.ts";
import { deleteRecordings } from "./test-recordings.ts";

/** How many samples too many the next logs seem to have. */
let miscount = 0;
vi.mock("../master/log-format.ts", async (load) => {
  const actual = await load<typeof import("../master/log-format.ts")>();
  const summarize: typeof actual.summarize = async (...log) => {
    const summary = await actual.summarize(...log);
    return { ...summary, sampleCount: summary.sampleCount + miscount };
  };
  return { ...actual, summarize };
});

const LISTED = 0x122;
const UNNAMED = 0x123;
/** Stored in km/h, where the log has hundredths. */
const GPS_SPEED = 0x700;
const FIX_MS = Date.parse("2026-11-09T15:00:00.000Z");

let folder: string;
const imported: number[] = [];

/** A record that is skipped, with a value that makes the content new on every run of the tests. */
const unique = () => record(LISTED, 0, randomInt(2 ** 31));

/**
 * The master saw a signal it lists at 1.0 s and 2.5 s, and one it does not at 0.8 s, when the GPS
 * got its fix.
 */
const session = () => [
  record(LISTED, 1000, 1500),
  record(UNNAMED, 800, 42),
  record(LISTED, 2500, 1600),
  unique(),
];

const deleteSignals = () => sql`delete from signals where can_id in ${sql([LISTED, UNNAMED])}`;

beforeAll(async () => {
  // An interrupted run leaves its signals, and a stored name is never replaced by a placeholder.
  await deleteSignals();
  folder = await mkdtemp(join(tmpdir(), "import-test-"));
});

afterAll(async () => {
  await deleteRecordings(imported);
  await deleteSignals();
  await sql.end();
  await rm(folder, { recursive: true });
});

async function importLog(records: Buffer[], companion = utc()) {
  const path = join(folder, randomUUID());
  await writeFile(path, Buffer.concat([companion, ...records]));
  const signals = new Map([[LISTED, { name: "test_listed", node: "test_node", units: "psi" }]]);
  const utcBytes = companion.length;
  const result = await importRecording({ name: "log.bin", path, utcBytes, signals });
  imported.push(result.id);
  return result;
}

test("dates every sample from the GPS fix, and names every signal", async () => {
  const { id, isNew } = await importLog(session(), utc(0, FIX_MS));

  expect(isNew).toBe(true);
  const [recording] = await db.select().from(recordings).where(eq(recordings.id, id));
  expect(recording).toMatchObject({
    startedAt: new Date(FIX_MS),
    endedAt: new Date(FIX_MS + 1700),
    gpsTime: true,
    sampleCount: 3,
  });
  const rows = await db
    .select({ time: samples.time, canId: samples.canId, value: samples.value })
    .from(samples)
    .where(eq(samples.recordingId, id))
    .orderBy(asc(samples.time));
  expect(rows).toEqual([
    { time: new Date(FIX_MS), canId: UNNAMED, value: 42 },
    { time: new Date(FIX_MS + 200), canId: LISTED, value: 1500 },
    { time: new Date(FIX_MS + 1700), canId: LISTED, value: 1600 },
  ]);
  const named = await db
    .select({ canId: signals.canId, name: signals.name })
    .from(signals)
    .where(inArray(signals.canId, [LISTED, UNNAMED]))
    .orderBy(signals.canId);
  expect(named).toEqual([
    { canId: LISTED, name: "test_listed" },
    { canId: UNNAMED, name: "unknown_0x123" },
  ]);
});

test("keeps a stored name when the master lists none", async () => {
  await sql`
    insert into signals values (${UNNAMED}, 'test_named_later', 'test_node', 'raw')
    on conflict (can_id) do update set name = excluded.name
  `;
  await importLog(session());

  const [row] = await db.select().from(signals).where(eq(signals.canId, UNNAMED));
  expect(row.name).toBe("test_named_later");
});

test("imports the same content once, and counts from power-on without a GPS fix", async () => {
  const records = session();
  const first = await importLog(records);
  expect(await importLog(records)).toEqual({ id: first.id, isNew: false });

  const [recording] = await db
    .select({ startedAt: recordings.startedAt, gpsTime: recordings.gpsTime })
    .from(recordings)
    .where(eq(recordings.id, first.id));
  expect(recording).toEqual({ startedAt: new Date(800), gpsTime: false });
});

test("makes one run of a log that comes twice at once", async () => {
  const records = session();
  const twice = await Promise.all([importLog(records), importLog(records)]);
  expect(twice[0].id).toBe(twice[1].id);
  expect(twice.map(({ isNew }) => isNew).sort()).toEqual([false, true]);
});

test("starts a run after the health events kept from before it, and stores them", async () => {
  const boot = record(0xe0, 300, 0x00800c0e);
  const { id } = await importLog([boot, ...session()], utc(0, 0, FIX_MS));

  const [recording] = await db.select().from(recordings).where(eq(recordings.id, id));
  expect(recording).toMatchObject({ startedAt: new Date(FIX_MS), sampleCount: 4 });
  const [first] = await db
    .select({ time: samples.time, canId: samples.canId })
    .from(samples)
    .where(eq(samples.recordingId, id))
    .orderBy(asc(samples.time));
  expect(first).toEqual({ time: new Date(FIX_MS - 500), canId: 0xe0 });
});

test("skips records without a master time, which old firmware logged", async () => {
  const stateReport = record(0x0c1, 0, 1);
  const ecvtFrame = record(0x181, 0xff00_0000, 2);
  const { id } = await importLog(
    [stateReport, record(LISTED, 1000, 1500), ecvtFrame, record(LISTED, 2500, 1600), unique()],
    utc(0, 0, 0, FIX_MS),
  );

  const [recording] = await db.select().from(recordings).where(eq(recordings.id, id));
  expect(recording).toMatchObject({
    startedAt: new Date(FIX_MS - 1500),
    endedAt: new Date(FIX_MS),
    sampleCount: 2,
  });
  expect(await db.$count(samples, eq(samples.recordingId, id))).toBe(2);
  expect(await db.$count(sampleSeconds, eq(sampleSeconds.recordingId, id))).toBe(2);
});

/** The samples stored for a run, by signal then time, with their time from `fixMs`. */
async function storedSamples(id: number, fixMs: number) {
  const rows = await db
    .select({ canId: samples.canId, time: samples.time, value: samples.value })
    .from(samples)
    .where(eq(samples.recordingId, id))
    .orderBy(asc(samples.canId), asc(samples.time));
  return rows.map(({ canId, time, value }) => [canId, time.getTime() - fixMs, value]);
}

/** `count` samples, a third of them of a signal that comes with the time `ofThird` gives. */
function longLog(count: number, ofThird: (i: number) => number) {
  const signalOf = (i: number) => [LISTED, UNNAMED, GPS_SPEED][i % 3];
  const written = Array.from({ length: count }, (_, i) => ({
    canId: signalOf(i),
    ms: i % 3 === 0 ? ofThird(i) : i,
    value: i % 2 ? -i : i,
  }));
  const records = written.map(({ canId, ms, value }) => record(canId, 1 + ms, value));
  const expected = written
    .map(({ canId, ms, value }) => [canId, ms, canId === GPS_SPEED ? value / 100 : value])
    .toSorted(([a, atA], [b, atB]) => a - b || atA - atB);
  return { records: [record(LISTED, 0, randomInt(2 ** 31)), ...records], expected };
}

test("keeps every sample of a log longer than a compressed batch, over two days", async () => {
  // Two chunks: from 1 s before midnight to 6 s after.
  const fixMs = Date.parse("2026-11-10T23:59:59.000Z");
  const { records, expected } = longLog(7000, (i) => i);
  const { id } = await importLog(records, utc(0, fixMs));

  expect(await storedSamples(id, fixMs)).toEqual(expected);
  const [{ total }] = await sql`
    select count(*)::int as total from sample_seconds where recording_id = ${id}
  `;
  expect(total).toBe(3 * 7);
});

test("keeps every sample of a signal that goes back in time", async () => {
  // A day of its own: rows that other tests insert into the same chunk would hide a wrong order.
  const fixMs = Date.parse("2026-11-13T15:00:00.000Z");
  const { records, expected } = longLog(7000, (i) => (i < 6000 ? i : i - 5000));
  const { id } = await importLog(records, utc(0, fixMs));

  expect(await storedSamples(id, fixMs)).toEqual(expected);
});

test("leaves nothing of an import that fails after its samples are stored", async () => {
  // Of this file's own signals: other tests write to the same tables meanwhile.
  const counts = () =>
    Promise.all(
      [samples, sampleSeconds].map((table) =>
        db.$count(table, inArray(table.canId, [LISTED, UNNAMED])),
      ),
    );
  const before = await counts();
  const records = session();
  miscount = 1;
  await expect(importLog(records)).rejects.toThrow("3 of 4 samples were stored");
  miscount = 0;

  expect(await counts()).toEqual(before);
  expect((await importLog(records)).isNew).toBe(true);
});
