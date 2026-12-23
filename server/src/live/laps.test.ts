import { eq } from "drizzle-orm";
import { afterAll, expect, type TestContext, test, vi } from "vitest";
import { app } from "../app.ts";
import { sync } from "../collector/collector.ts";
import { db, sql } from "../db/index.ts";
import { formulas, masterLogs, recordings, trackLines } from "../db/schema.ts";
import { type LiveSample, Master } from "../master/client.ts";
import { startLine } from "../master/test-master.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";
import { findLaps, readTrack } from "../recordings/track.ts";
import { LapTimer } from "./laps.ts";
import { connectCar } from "./test-live.ts";

const LOG = "live_laps.bin";
const LAP_SECONDS = 60;
const line = { lat: 45.4, lon: -73.9 };

/** What live gives `seconds` after the car drove over the line: the last fix, five a second. */
function samplesAt(seconds: number): LiveSample[] {
  const timestampMs = Math.floor(seconds * 5) * 200;
  const angle = (2 * Math.PI * timestampMs) / 1000 / LAP_SECONDS;
  const lat = line.lat + (80 * Math.sin(angle)) / 111_195;
  const lon = line.lon + (80 * (Math.cos(angle) - 1)) / 78_000;
  return [3000, lat * 1e7, lon * 1e7].map((value, i) => ({
    canId: 0x700 + i,
    value: Math.round(value),
    timestampMs,
    sequence: 1,
    stale: false,
  }));
}

/** The laps after `until` seconds, with the car out of range during each of `holes`. */
function lapsAfter(until: number, holes: [number, number][] = [], lines = [line]) {
  const timer = new LapTimer(() => [{ lines }]);
  for (let seconds = 5; seconds <= until; seconds += 0.25) {
    if (holes.some(([from, to]) => from < seconds && seconds < to)) continue;
    timer.take("a.bin", true, seconds * 1000, samplesAt(seconds));
  }
  return timer.at(until * 1000);
}

afterAll(async () => {
  const made = await db.select().from(recordings).where(eq(recordings.name, LOG));
  if (made.length > 0) await deleteRecordings(made.map(({ id }) => id));
  await db.delete(masterLogs).where(eq(masterLogs.name, LOG));
  await sql.end();
});

const about = (seconds: number) => expect.closeTo(seconds, 1);

test("times the laps as the car crosses the line", () => {
  expect(lapsAfter(58)).toMatchObject({ count: 0, last: null, best: null });
  expect(lapsAfter(70)).toMatchObject({ count: 0, last: null, current: about(10) });
  expect(lapsAfter(200)).toEqual({
    count: 2,
    atLeast: false,
    last: about(LAP_SECONDS),
    best: about(LAP_SECONDS),
    current: about(20),
  });
  expect(lapsAfter(200, [], [{ lat: 45.5, lon: -73.9 }])).toBeUndefined();
});

test("gives no time for what the car did out of range", () => {
  // Out of range away from the line, as on most laps of a race: the times are right.
  expect(lapsAfter(200, [[140, 170]])).toMatchObject({ count: 2, atLeast: false, last: about(60) });
  // On the line: the lap counts, and its time is not known, nor the time since.
  expect(lapsAfter(200, [[178, 183]])).toMatchObject({
    count: 2,
    last: null,
    best: about(60),
    current: null,
  });
  // For more than a lap: some may be missing.
  expect(lapsAfter(320, [[130, 290]])).toMatchObject({ atLeast: true, last: null });
  // On the line for the first time: until another lap tells, it may be one lap or two.
  const first: [number, number][] = [[108, 132]];
  expect(lapsAfter(190, first)).toMatchObject({ count: 1, atLeast: true, last: null, best: null });
  expect(lapsAfter(250, first)).toMatchObject({ count: 2, atLeast: true, best: about(60) });
  // Out of range for good, once it should have been back.
  expect(lapsAfter(300, [[185, 400]])).toMatchObject({ atLeast: true, current: null });
});

test("a new recording starts over, and laps may be missing in one found on its way", () => {
  const timer = new LapTimer(() => [{ lines: [line] }]);
  for (let seconds = 5; seconds < 200; seconds++) {
    timer.take("a.bin", true, seconds * 1000, samplesAt(seconds));
  }
  expect(timer.at(200_000)?.count).toBe(2);
  for (let seconds = 200; seconds < 310; seconds++) {
    timer.take("b.bin", false, seconds * 1000, samplesAt(seconds));
  }
  expect(timer.at(310_000)).toMatchObject({ count: 1, atLeast: true });
});

/** A start line and two formulas, one that a single sample of each signal gives, and one not. */
async function saveWork({ onTestFinished }: TestContext) {
  const expressions = ["if(gps_speed > 3, engine_rpm / bearing_rpm)", "derivative(engine_rpm)"];
  const made = await db
    .insert(formulas)
    .values(
      expressions.map((expression) => ({
        name: expression,
        expression,
        units: "",
        team: "Powertrain",
      })),
    )
    .returning();
  const [track] = await db
    .insert(trackLines)
    .values({ lines: [startLine] })
    .returning();
  onTestFinished(async () => {
    for (const { id } of made) await db.delete(formulas).where(eq(formulas.id, id));
    await db.delete(trackLines).where(eq(trackLines.id, track.id));
  });
  return made.map(({ id }) => `calc_${id}`);
}

test("laps and calculated signals are those of the run once imported", async (context) => {
  const [ratio, slope] = await saveWork(context);
  // Fast enough for a few laps: 400 m in 2.5 s.
  const car = await connectCar(context, { lapSeconds: 2.5 });
  await car.until("idle");
  await car.send("POST", "/start", { name: LOG.replace(".bin", "") });
  const rows = await car.open(20);
  await vi.waitFor(() => expect(rows.at(-1)?.laps?.count).toBe(3), { timeout: 20_000 });
  const offered = (await car.read("/signals")).map(({ name }: { name: string }) => name);
  expect(offered).toContain(ratio);
  expect(offered).not.toContain(slope);

  await car.send("POST", "/stop");
  await car.until("idle");
  await sync(new Master(car.masterUrl));
  const [run] = await db.select().from(recordings).where(eq(recordings.name, LOG));

  const { laps } = findLaps(await readTrack(run.id, run.startedAt.getTime()), [startLine]);
  const times = laps.slice(0, 3).map(({ start, end }) => end - start);
  const seen = rows.find((row) => row.laps?.count === 3)?.laps;
  expect(seen).toMatchObject({
    last: expect.closeTo(times[2], 1),
    best: expect.closeTo(Math.min(...times), 1),
  });

  const response = await app.request(
    `/api/recordings/${run.id}/samples?signals=${ratio}&points=10000`,
  );
  const { values } = (await response.json()) as { values: Record<string, number[]> };
  const live = rows.flatMap((row) => row.values[ratio] ?? []);
  expect(live.length).toBeGreaterThan(50);
  expect(live.filter((value) => !values[ratio].includes(value))).toEqual([]);
}, 40_000);
