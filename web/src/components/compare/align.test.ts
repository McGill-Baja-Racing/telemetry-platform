import { expect, test } from "vitest";
import { align, type LapData, secondsAt } from "./align.ts";

function steadyLap(start: number, seconds: number, metres: number, value: (t: number) => number) {
  const fixes = Array.from({ length: seconds + 1 }, (_, i) => i);
  const time = Array.from({ length: seconds * 10 + 1 }, (_, i) => start + i / 10);
  return {
    lap: { start, end: start + seconds, distance: metres, splits: [] },
    track: {
      time: fixes.map((t) => start + t),
      distance: fixes.map((t) => 500 + (t * metres) / seconds),
    },
    samples: { time, values: { s: time.map((t) => value(t - start)) } },
  } satisfies LapData;
}

const laps: [LapData, LapData] = [
  steadyLap(100, 10, 100, (t) => (t === 5 ? 9 : 1)),
  steadyLap(200, 12, 110, () => 2),
];

test("aligns two laps by distance, the second stretched to the first one's length", () => {
  const { x, values, delta = [] } = align("distance", laps, 20);
  expect(x).toHaveLength(20);
  expect([x[0], x.at(-1)]).toEqual([0, 100]);
  expect(values[0].s.filter((v) => v === 9)).toHaveLength(1);
  expect(values[1].s.every((v) => v === 2)).toBe(true);
  expect(delta[0]).toBe(0);
  expect(delta[10]).toBeCloseTo(-0.02 * x[10]);
  expect(delta.at(-1)).toBeCloseTo(-2);
});

test("aligns two laps by time, the shorter one ending first", () => {
  const { x, values, delta = [] } = align("time", laps, 24);
  expect(x.at(-1)).toBe(12);
  expect(values[0].s.at(-1)).toBeNull();
  expect(values[1].s.at(-1)).toBe(2);
  // Where the first lap is after `t` seconds, the second lap gets after 1.2 t.
  expect(delta[19]).toBeCloseTo(-0.2 * x[19]);
  expect(delta.at(-1)).toBeNull();
});

test("puts whole runs side by side without stretching them, nor a time delta", () => {
  const [short, long] = laps.map((lap) => ({ ...lap, whole: true }));
  const { x, values, delta } = align("distance", [short, long], 44);
  expect(x.at(-1)).toBe(110);
  expect(values[0].s.at(-1)).toBeNull();
  expect(values[1].s.at(-1)).toBe(2);
  expect(delta).toBeUndefined();
});

test("finds the second of each lap at a distance, the second one stretched", () => {
  const [first, second] = secondsAt("distance", laps, 50);
  expect(first).toBeCloseTo(105);
  expect(second).toBeCloseTo(206);
});

test("finds the second of each lap at a time, the shorter one waiting at its end", () => {
  expect(secondsAt("time", laps, 5)).toEqual([105, 205]);
  expect(secondsAt("time", laps, 11)).toEqual([110, 211]);
});
