import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { db, sql } from "../db/index.ts";
import { recordings, sampleSeconds, samples, signals } from "../db/schema.ts";
import { record } from "../master/test-logs.ts";
import { importRecording } from "./import.ts";
import { deleteRecordings } from "./test-recordings.ts";

const LISTED = 0x122;
const UNNAMED = 0x123;
const FIX_MS = Date.parse("2026-11-09T15:00:00.000Z");

let folder: string;
let path: string;
const imported: number[] = [];

/**
 * The master saw a signal it lists at 1.0 s and 2.5 s, and one it does not at 0.8 s, when the GPS
 * got its fix.
 */
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "import-test-"));
  path = join(folder, "log.bin");
  await writeFile(
    path,
    Buffer.concat([
      record(LISTED, 1000, 1500),
      record(UNNAMED, 800, 42),
      record(LISTED, 2500, 1600),
    ]),
  );
});

afterAll(async () => {
  await deleteRecordings(imported);
  await sql`delete from signals where can_id in ${sql([LISTED, UNNAMED])}`;
  await sql.end();
  await rm(folder, { recursive: true });
});

async function importLog(
  sha256: string,
  firstUtc: { index: number; utcMs: number } | null,
  file = path,
) {
  const names = new Map([[LISTED, { name: "test_listed", node: "test_node", units: "psi" }]]);
  const result = await importRecording({
    name: "log.bin",
    path: file,
    sha256,
    signals: names,
    firstUtc,
  });
  imported.push(result.id);
  return result;
}

test("dates every sample from the GPS fix, and names every signal", async () => {
  const { id, isNew } = await importLog(randomUUID(), { index: 1, utcMs: FIX_MS });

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
  await importLog(randomUUID(), null);

  const [row] = await db.select().from(signals).where(eq(signals.canId, UNNAMED));
  expect(row.name).toBe("test_named_later");
});

test("imports the same content once, and counts from power-on without a GPS fix", async () => {
  const sha256 = randomUUID();
  const first = await importLog(sha256, null);
  expect(await importLog(sha256, null)).toEqual({ id: first.id, isNew: false });

  const [recording] = await db
    .select({ startedAt: recordings.startedAt, gpsTime: recordings.gpsTime })
    .from(recordings)
    .where(eq(recordings.id, first.id));
  expect(recording).toEqual({ startedAt: new Date(800), gpsTime: false });
});

test("skips records without a master time, which old firmware logged", async () => {
  const strays = join(folder, "strays.bin");
  const stateReport = record(0x0c1, 0, 1);
  const ecvtFrame = record(0x181, 0xff00_0000, 2);
  await writeFile(
    strays,
    Buffer.concat([stateReport, record(LISTED, 1000, 1500), ecvtFrame, record(LISTED, 2500, 1600)]),
  );

  const { id } = await importLog(randomUUID(), { index: 3, utcMs: FIX_MS }, strays);

  const [recording] = await db.select().from(recordings).where(eq(recordings.id, id));
  expect(recording).toMatchObject({
    startedAt: new Date(FIX_MS - 1500),
    endedAt: new Date(FIX_MS),
    sampleCount: 2,
  });
  expect(await db.$count(samples, eq(samples.recordingId, id))).toBe(2);
  expect(await db.$count(sampleSeconds, eq(sampleSeconds.recordingId, id))).toBe(2);
});
