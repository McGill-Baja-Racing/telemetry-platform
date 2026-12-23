import { expect, test } from "vitest";
import { brakesOf } from "./brakes.ts";
import { gearingOf } from "./powertrain.ts";
import { speedsOf } from "./runs.ts";
import { quantile, type Range, type Second, type SignalKey } from "./seconds.ts";
import { startsOf } from "./starts.ts";
import { suspensionOf } from "./suspension.ts";

const range = (min: number, max = min, minFirst = true): Range => ({ min, max, minFirst });

/** One second per item, from 0, at 25 km/h unless the item says otherwise. */
function drive(items: ({ [Key in SignalKey]?: Range } & { at?: number })[], run = 1): Second[] {
  return items.map((item, at) => ({ run, at, speed: range(25), ...item }));
}

test("a quantile falls between two values", () => {
  expect(quantile([4, 1, 3, 2], 0.5)).toBe(2.5);
  expect(quantile([], 0.5)).toBeNull();
});

test("the top speed is where it was reached, and a run that never drove is left out", () => {
  const pushed = drive([{ speed: range(0, 4) }], 2);
  const drove = drive([{ speed: range(0, 2) }, { speed: range(2, 31) }, { speed: range(20, 28) }]);
  expect(speedsOf([...drove, ...pushed])).toEqual([
    { run: 1, topSpeed: 31, from: 1, to: 2, moving: 2 },
  ]);
});

const off = { frontBrake: range(4), rearBrake: range(6) };
const press = (front: number, rear: number, minFirst = true) => ({
  frontBrake: range(4, front, minFirst),
  rearBrake: range(6, rear, minFirst),
});

test("a braking lasts while the pedal is pressed, and gives its highest pressures", () => {
  const { count, hardest } = brakesOf(
    drive([
      off,
      { speed: range(27, 30), ...press(300, 420) },
      {
        speed: range(18, 27),
        frontBrake: range(350, 400),
        rearBrake: range(500, 580),
      },
      { speed: range(15, 18), ...press(200, 290, false) },
      { speed: range(14, 16), ...off },
    ]),
  );
  expect(count).toBe(1);
  expect(hardest).toEqual([
    { run: 1, from: 1, to: 4, front: 400, rear: 580, ratio: 1.45, speedBefore: 30, speedAfter: 14 },
  ]);
});

test("pressing again in the next second is another braking", () => {
  const seconds = drive([off, press(300, 420, false), press(300, 420), off]);
  expect(brakesOf(seconds).count).toBe(2);
});

test("holding the car once stopped is not part of the braking", () => {
  const { hardest } = brakesOf(
    drive([off, press(300, 420), { speed: range(0, 1), ...press(1900, 1540) }]),
  );
  expect(hardest).toMatchObject([{ from: 1, to: 2, front: 300, rear: 420, speedAfter: 0 }]);
});

test("brakes pressed on a parked car are left out", () => {
  const parked = { speed: range(0) };
  expect(brakesOf(drive([{ ...parked, ...press(900, 1200) }, parked])).count).toBe(0);
});

test("a rear sensor at its top gives no ratio, nor does a light braking", () => {
  const { hardest } = brakesOf(drive([press(1900, 1540), off, press(150, 220)]));
  expect(hardest.map(({ ratio }) => ratio)).toEqual([null, null]);
});

test("the ratio of a run is compared from its first brakings to its last", () => {
  const brakings = Array.from({ length: 15 }, (_, i) => press(400, i < 5 ? 600 : 480));
  const { runs } = brakesOf(drive(brakings.flatMap((braking) => [braking, off])));
  expect(runs).toMatchObject([
    { run: 1, count: 15, comparable: true, ratio: 1.2, ratioAtStart: 1.5, ratioAtEnd: 1.2 },
  ]);
});

test("a shock gives its range and the share of the time it moved", () => {
  const { shocks, runs, moves } = suspensionOf(
    drive([
      { front_lin_pot_1: range(20) },
      { front_lin_pot_1: range(20, 21) },
      { front_lin_pot_1: range(20, 70) },
      { front_lin_pot_1: range(24) },
      { front_lin_pot_1: range(90), speed: range(0) },
    ]),
  );
  expect(shocks).toMatchObject([
    { shock: "front_lin_pot_1", low: 20, high: 70, usual: 22.25, moving: 0.25 },
  ]);
  expect(runs).toMatchObject([{ run: 1, shocks: [{ low: 20, high: 70, usual: 22.25 }] }]);
  expect(moves).toEqual([{ shock: "front_lin_pot_1", run: 1, from: 1, to: 3, low: 20, high: 70 }]);
});

test("a pot that mostly reads 0 has no moves, and one out of its scale is not a shock", () => {
  const { shocks, moves } = suspensionOf(
    drive([
      { front_lin_pot_2: range(0), rear_lin_pot_1: range(900, 1748) },
      { front_lin_pot_2: range(0, 97) },
      { front_lin_pot_2: range(0) },
    ]),
  );
  expect(shocks.map(({ shock }) => shock)).toEqual(["front_lin_pot_2"]);
  expect(moves).toEqual([]);
});

test("a hit is the highest reading of each axis, whatever its sign", () => {
  const still = { accelX: range(0), accelY: range(1), accelZ: range(0) };
  const landing = { accelX: range(-0.5, 0.2), accelY: range(-1, 4.1), accelZ: range(-2, 1) };
  const { hits } = suspensionOf(drive([still, still, still, landing, still]));
  expect(hits[0]).toEqual({ run: 1, from: 3, to: 4, x: 0.5, y: 4.1, z: 2 });
  expect(hits.map(({ from }) => from)).toEqual([3, 0]);
});

/** GPS fixes a second apart, from 0, as the steps between them. */
function stepsOf(speeds: number[]) {
  return speeds
    .slice(1)
    .map((speed, i) => ({ run: 1, at: i + 1, speed, atBefore: i, speedBefore: speeds[i] }));
}

test("a standing start is timed from 3 to 20 and 30 km/h, between two fixes", () => {
  const [start, ...others] = startsOf(stepsOf([0, 0, 6, 16, 24, 36, 36]));
  expect(others).toEqual([]);
  expect(start.from).toBeCloseTo(1.5);
  expect(start.to20).toBeCloseTo(2);
  expect(start.to30).toBeCloseTo(3);
});

test("a car already rolling, a slow start or a GPS dropout is no standing start", () => {
  expect(startsOf(stepsOf([10, 20, 36]))).toEqual([]);
  expect(startsOf(stepsOf([0, 5, ...Array(12).fill(15), 36]))).toEqual([]);
  const [first, second] = stepsOf([0, 15, 36]);
  expect(startsOf([first, { ...second, at: 6 }])).toEqual([]);
});

test("the engine speed is the AiM one when there is one, without zeros or peaks", () => {
  const at30 = { speed: range(30), bearing: range(1000), aim: range(2600, 2700) };
  const { runs } = gearingOf(
    drive([
      ...Array(3).fill({ ...at30, engine: range(2700, 2800) }),
      { ...at30, aim: range(0, 2650) },
      { ...at30, aim: range(2650, 6000) },
    ]),
  );
  expect(runs).toEqual([
    {
      run: 1,
      engineFrom: "aim",
      engine: 2650,
      engineLow: 2650,
      engineHigh: 2650,
      ratios: [null, 2.65, null],
    },
  ]);
});
