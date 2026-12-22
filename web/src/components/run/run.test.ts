import { expect, test } from "vitest";
import { bestLap, hasDriven, lapAt, lapOf, momentsOf, partLabel, runFacts } from "./run.ts";

test("finds the lap of a moment and the fastest lap", () => {
  const laps = [
    { start: 5, end: 25, distance: 300 },
    { start: 25, end: 43, distance: 300 },
  ];
  expect(lapAt(laps, 25)).toBe(1);
  expect(lapAt(laps, 4)).toBe(-1);
  expect(lapAt(laps, 43)).toBe(-1);
  expect(bestLap(laps)).toBe(laps[1]);
  expect(bestLap([])).toBeUndefined();
});

test("finds the moments a signal is above or below a value", () => {
  const samples = {
    time: [0, 1, 2, 3, 4, 5, 9, 10],
    values: { speed: [1, null, 5, 6, null, 5, 7, 2], rpm: [3, 3, 3, 3, 3, 3, 3, 3] },
  };
  expect(momentsOf(samples, { signal: "speed", above: true, value: 4 })).toEqual([
    [2, 5],
    [9, 9],
  ]);
  expect(momentsOf(samples, { signal: "speed", above: false, value: 4 })).toEqual([
    [0, 0],
    [10, 10],
  ]);
  expect(momentsOf(samples, { signal: "gone", above: true, value: 0 })).toEqual([]);
});

test("finds the lap a range lies in, to the millisecond", () => {
  const laps = [
    { start: 5.0004, end: 25.1236, distance: 300 },
    { start: 25.1236, end: 43, distance: 300 },
  ];
  expect(lapOf(laps, [5, 25.124])).toEqual({ index: 0, lap: laps[0], whole: true });
  expect(lapOf(laps, [30, 40])).toEqual({ index: 1, lap: laps[1], whole: false });
  expect(lapOf(laps, [20, 30])).toBeUndefined();
});

test("describes a run, with its distance and laps once they are known", () => {
  const run = {
    startedAt: "2026-11-08T14:32:00Z",
    endedAt: "2026-11-08T14:44:41Z",
    gpsTime: false,
  };
  expect(runFacts(run, undefined, [])).toEqual([
    { label: "Started", value: "No GPS time" },
    { label: "Duration", value: "12:41" },
  ]);
  const laps = [{ start: 5, end: 94.5, distance: 900 }];
  expect(runFacts(run, 4321, laps).slice(2)).toEqual([
    { label: "Distance", value: "4.3", unit: "km" },
    { label: "Laps", value: "1, best 1:29.500" },
  ]);
});

test("names a part of a run by its lap when it is a whole one", () => {
  const laps = [{ start: 5, end: 25, distance: 300 }];
  expect(partLabel(laps, [5, 25])).toBe("Lap 1");
  expect(partLabel(laps, [6, 25])).toBe("0:06 to 0:25");
  expect(partLabel([], [1780.4, 1983])).toBe("29:40 to 33:03");
});

test("draws no track for a car that stayed in place, or without two fixes", () => {
  const lat = [45.5, 45.50001, 45.49999];
  expect(hasDriven({ lat, lon: [-73.4, -73.40008, -73.4] })).toBe(false);
  expect(hasDriven({ lat, lon: [-73.4, -73.4004, -73.4] })).toBe(true);
  expect(hasDriven({ lat: [45.5], lon: [-73.4] })).toBe(false);
  expect(hasDriven({ lat: [], lon: [] })).toBe(false);
});
