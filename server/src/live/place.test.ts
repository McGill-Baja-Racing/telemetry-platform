import { afterAll, expect, test, vi } from "vitest";
import { sql } from "../db/index.ts";
import type { LiveSample } from "../master/client.ts";
import { type Fix, fixIn } from "./laps.ts";
import { Ground, Whereabouts } from "./place.ts";
import { connectCar, patience } from "./test-live.ts";

afterAll(() => sql.end());

const METRES_PER_DEGREE = 111_195;

/** A fix `metres` north of where the car started. */
const fixAt = (time: number, metres: number, speed: number): Fix => ({
  time,
  lat: 45.4 + metres / METRES_PER_DEGREE,
  lon: -73.9,
  speed,
});

type Leg = { until: number; speed: number; unread?: "car" | "gps" };

/** Where the car is after `legs`, each at its own speed in km/h, five fixes a second. */
function placeAfter(...legs: Leg[]) {
  const car = new Whereabouts();
  let [now, metres] = [0, 0];
  for (const { until, speed, unread } of legs) {
    for (; now < until; now = Math.round(now * 5 + 1) / 5) {
      metres += speed / 3.6 / 5;
      if (unread !== "car") car.take(now, unread ? null : fixAt(now, metres, speed));
    }
  }
  return car.at(now);
}

const stoppedFor = (seconds: number, atLeast = false) => ({
  lost: null,
  stopped: { seconds: expect.closeTo(seconds, 0), atLeast },
});
const driving = { lost: null, stopped: null };

test("a stop is a car that stays under 3 km/h for 5 s, until it drives off", () => {
  expect(placeAfter({ until: 60, speed: 30 })).toMatchObject(driving);
  expect(placeAfter({ until: 60, speed: 30 }, { until: 64, speed: 1 })).toMatchObject(driving);
  const parked: Leg[] = [
    { until: 60, speed: 30 },
    { until: 190, speed: 1 },
  ];
  expect(placeAfter(...parked)).toMatchObject(stoppedFor(130));
  // The speed of a parked car wanders over 3 km/h, and jumps now and then.
  const wandering = [...parked, { until: 195, speed: 4 }, { until: 196, speed: 9 }];
  expect(placeAfter(...wandering, { until: 200, speed: 1 })).toMatchObject(stoppedFor(140));
  expect(placeAfter(...parked, { until: 193, speed: 9 })).toMatchObject(driving);
  // Nobody saw it come to its stop.
  expect(placeAfter({ until: 30, speed: 0 })).toMatchObject(stoppedFor(30, true));
});

test("a car out of range is not a stopped car", () => {
  const away: Leg = { until: 105, speed: 0, unread: "car" };
  const drove: Leg = { until: 60, speed: 30 };
  expect(placeAfter(drove, away)).toMatchObject({
    lost: "car",
    age: expect.closeTo(45, 0),
    stopped: null,
  });
  expect(placeAfter(drove, { ...away, unread: "gps" })).toMatchObject({ lost: "gps" });
  // Back and stopped: since when, nobody knows.
  expect(placeAfter(drove, away, { until: 115, speed: 0 })).toMatchObject(stoppedFor(10, true));
  expect(placeAfter(drove, away, { until: 115, speed: 30 })).toMatchObject(driving);
});

test("a stop goes on through a short silence, if the car is still there", () => {
  const stopped: Leg[] = [
    { until: 60, speed: 30 },
    { until: 100, speed: 0 },
  ];
  const seen = placeAfter(...stopped, { until: 120, speed: 0, unread: "car" });
  // The stop is known up to the last fix.
  expect(seen).toMatchObject({ lost: "car", stopped: { seconds: expect.closeTo(40, 0) } });
  const after = (hole: Leg) => placeAfter(...stopped, hole, { until: hole.until + 10, speed: 0 });
  expect(after({ until: 120, speed: 0, unread: "car" })).toMatchObject(stoppedFor(70));
  // It moved, or had the time for a lap.
  expect(after({ until: 120, speed: 9, unread: "car" })).toMatchObject(stoppedFor(10, true));
  expect(after({ until: 180, speed: 0, unread: "car" })).toMatchObject(stoppedFor(10, true));
});

test("nothing is said of a car without a fix", () => {
  const sampled = (canId: number, value: number, timestampMs = 5000): LiveSample => ({
    canId,
    value,
    timestampMs,
    sequence: 1,
    stale: false,
  });
  const speed = sampled(0x700, 3000);
  const lat = sampled(0x701, 45.4e7);
  const lon = sampled(0x702, -73.9e7);
  expect(fixIn([speed, lat, lon])).toEqual({ time: 5, speed: 30, lat: 45.4, lon: -73.9 });
  expect(fixIn([])).toBeNull();
  expect(fixIn([speed, sampled(0x701, 0), sampled(0x702, 0)])).toBeNull();
  // Read while the car was writing it.
  expect(fixIn([sampled(0x700, 3000, 5200), lat, lon])).toBeNull();
  expect(new Whereabouts().at(10)).toBeUndefined();
});

test("the ground driven stays small, whole and joined however long the race", () => {
  /** A lap of `radius` metres, driven a little off the last one, as GPS sees it. */
  const drive = (radius: number, laps: number) => {
    let ground = new Ground();
    for (let time = 0; time < laps * 100; time += 0.2) {
      const angle = (2 * Math.PI * time) / 100;
      const off = radius + 3 * Math.sin(time);
      ground = ground.with({
        lat: 45.4 + (off * Math.sin(angle)) / METRES_PER_DEGREE,
        lon:
          -73.9 + (off * Math.cos(angle)) / (METRES_PER_DEGREE * Math.cos((45.4 * Math.PI) / 180)),
      });
    }
    return ground.outline;
  };
  const [one, many] = [drive(80, 1.02), drive(80, 50)];
  expect(one.lat.length).toBeGreaterThan(200);
  // The first lap is one line, which ends where it began.
  expect(one.starts.filter((isStart) => isStart)).toHaveLength(1);
  expect([one.lat.at(-1), one.lon.at(-1)]).toEqual([one.lat[0], one.lon[0]]);
  expect(many.lat.length).toBeLessThan(6 * one.lat.length);

  const far = drive(3000, 2);
  expect(far.lat.length).toBeLessThanOrEqual(2000);
  expect(far.starts.filter((isStart) => isStart).length).toBeLessThan(5);
  const north = (Math.max(...far.lat) - 45.4) * METRES_PER_DEGREE;
  expect(north).toBeGreaterThan(2950);
});

test("a stop leaves the track whole, and a silence leaves a hole in it", () => {
  const drive = (...unread: number[]) => {
    const car = new Whereabouts();
    for (let time = 0; time < 40; time++) {
      const speed = time > 10 && time < 20 ? 1 : 30;
      const metres = 6 * (time - Math.min(Math.max(time - 10, 0), 10));
      if (!unread.includes(time)) car.take(time, fixAt(time, metres, speed));
    }
    return car.ground.outline.starts.flatMap((isStart, i) => (isStart ? i : []));
  };
  expect(drive()).toEqual([0]);
  expect(drive(30, 31, 32)).toHaveLength(2);
});

test("a page opened late gets the whole track, then only what is new", async (context) => {
  const { master, until, open, read } = await connectCar(context, {
    logger: "running",
    lapSeconds: 10,
  });
  await until("recording");
  const early = await open(10);
  const points = (rows: typeof early) => rows.flatMap(({ track }) => track ?? []);
  await vi.waitFor(() => expect(points(early).at(-1)?.from).toBeGreaterThan(20), patience);
  expect(points(early)[0].from).toBe(0);

  const late = await open(10);
  await vi.waitFor(() => expect(points(late).length).toBeGreaterThan(0), patience);
  expect(points(late)[0]).toMatchObject({ from: 0 });
  expect(points(late)[0].lat.length).toBeGreaterThan(20);

  master.park(60);
  await vi.waitFor(() => expect(late.at(-1)?.place?.stopped?.seconds).toBeGreaterThan(5), patience);
  expect((await read()).place).toMatchObject({ lost: null, stopped: { atLeast: false } });
  master.silence("master_gps");
  await vi.waitFor(() => expect(late.at(-1)?.place?.lost).toBe("gps"), patience);
  await master.disconnect();
  await vi.waitFor(() => expect(late.at(-1)?.place?.lost).toBe("car"), patience);
}, 40_000);
