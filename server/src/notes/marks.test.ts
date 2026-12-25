import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { asc, eq, inArray } from "drizzle-orm";
import { afterAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sync } from "../collector/collector.ts";
import { db, sql } from "../db/index.ts";
import { marks, masterLogs, notes, recordings } from "../db/schema.ts";
import { connectCar } from "../live/test-live.ts";
import { Master } from "../master/client.ts";
import { record, utc } from "../master/test-logs.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";
import { addMark } from "./marks.ts";

const GPS_LOG = "marks_gps.bin";
const PLAIN_LOG = "marks_plain.bin";
const HAND_LOG = "marks_hand.bin";
const CAR_LOG = "marks_car_renamed.bin";
const POWERED_ON = Date.parse("2026-11-09T15:00:00.000Z");
const who = { team: "Suspension", author: "Sam", text: "Marked moment" };

const notesOf = (log: string) =>
  db
    .select({ at: notes.at, text: notes.text, author: notes.author, team: notes.team })
    .from(notes)
    .innerJoin(recordings, eq(recordings.id, notes.recordingId))
    .where(eq(recordings.name, log))
    .orderBy(asc(notes.at));

const readings = (firstMs: number, count: number) =>
  Array.from({ length: count }, (_, i) => record(0x0b1, firstMs + i * 1000, i));

afterAll(async () => {
  const logs = [GPS_LOG, PLAIN_LOG, HAND_LOG, CAR_LOG];
  const made = await db.select().from(recordings).where(inArray(recordings.name, logs));
  if (made.length > 0) await deleteRecordings(made.map(({ id }) => id));
  await db.delete(marks).where(inArray(marks.log, logs));
  await sql.end();
});

test("puts each moment at its place in the run, which can start after its log", async (context) => {
  const { master, masterUrl } = await connectCar(context);
  // A health event the car kept from before the run, then 30 s of readings, the GPS fix 3 s in.
  const log = [record(0x0e0, 1_000, 0), ...readings(60_000, 31)];
  master.logs.set(GPS_LOG, Buffer.concat(log));
  const times = log.map((_, i) => (i < 4 ? 0 : POWERED_ON + 59_000 + i * 1000));
  master.logs.set(`${GPS_LOG}.utc`, utc(...times));
  master.logs.set(PLAIN_LOG, Buffer.concat(readings(5_000, 21)));

  await addMark({ ...who, log: GPS_LOG, carMs: 72_500 });
  // Marked after the car lost power, then one of a log that had the same name long ago.
  await addMark({ ...who, log: GPS_LOG, carMs: 95_000 });
  const stray = await addMark({ ...who, log: GPS_LOG, carMs: 3_000_000 });
  await addMark({ ...who, log: PLAIN_LOG, carMs: 11_000 });
  await sync(new Master(masterUrl));

  expect((await notesOf(GPS_LOG)).map((note) => note.at)).toEqual([12.5, 30]);
  expect((await notesOf(PLAIN_LOG)).map((note) => note.at)).toEqual([6]);
  const [left] = await db.select().from(marks).where(eq(marks.id, stray.id));
  expect(left.noteId).toBeNull();
});

test("a log sent by hand gets its moments too, once", async () => {
  const log = Buffer.concat(readings(5_000, 26));
  await addMark({ ...who, log: HAND_LOG, carMs: 11_000 });
  const key = createHash("sha256").update(log).digest("hex");
  const upload = () =>
    app.request(`/api/uploads?name=${HAND_LOG}&key=${key}`, { method: "POST", body: log });
  expect((await upload()).status).toBe(200);
  expect((await upload()).status).toBe(200);
  expect((await notesOf(HAND_LOG)).map((note) => note.at)).toEqual([6]);
});

test("keeps a moment through a lost link and a restart, and adds it once", async (context) => {
  const { master, masterUrl, send, until } = await connectCar(context);
  await until("idle");
  await send("POST", "/start", { name: "marks_car" });
  const startedAt = performance.now();
  await until("recording");
  await sleep(1500);

  const press = async () => {
    const seconds = (performance.now() - startedAt) / 1000;
    const response = await send("POST", "/marks", { team: "Drivers" });
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: number };
    return { id, seconds };
  };
  const inRange = await press();
  await master.disconnect();
  await sleep(1500);
  const outOfRange = await press();
  await master.listen(Number(new URL(masterUrl).port));
  await send("POST", "/stop");
  await until("idle");
  await send("PATCH", "/logs/marks_car.bin", { name: "marks_car_renamed" });

  await sync(new Master(masterUrl));
  const words = { team: "Drivers", author: "Alex", text: "Lost a wheel" };
  expect((await send("PATCH", `/marks/${inRange.id}`, words)).status).toBe(200);
  // As after a restart between the marks' notes and the log being noted as collected.
  await db.delete(masterLogs).where(eq(masterLogs.name, CAR_LOG));
  await sync(new Master(masterUrl));

  const saved = await notesOf(CAR_LOG);
  expect(saved).toMatchObject([words, { text: "Marked moment", author: "Someone" }]);
  for (const [i, { seconds }] of [inRange, outOfRange].entries()) {
    expect(Math.abs((saved[i].at ?? 0) - seconds)).toBeLessThan(0.2);
  }
}, 30_000);
