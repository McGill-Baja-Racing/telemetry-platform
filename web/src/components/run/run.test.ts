import { expect, test } from "vitest";
import {
  bestLap,
  bestSectors,
  equalSectors,
  formatStarted,
  hasDriven,
  isForgettable,
  isOnTrack,
  type Lap,
  lapAt,
  lapGap,
  lapOf,
  momentsOf,
  movedAt,
  partLabel,
  runFacts,
  runOptions,
  sectorGaps,
  sectorOf,
  sectorTimes,
  speedByPlace,
  speedScale,
  stoppedTime,
  trackOf,
  unpackTrack,
} from "./run.ts";

test("finds the lap of a moment and the fastest lap", () => {
  const laps = [
    { start: 5, end: 25, distance: 300, sectors: [] },
    { start: 25, end: 43, distance: 300, sectors: [] },
  ];
  expect(lapAt(laps, 25)).toBe(1);
  expect(lapAt(laps, 4)).toBe(-1);
  expect(lapAt(laps, 43)).toBe(-1);
  expect(bestLap(laps)).toBe(laps[1]);
  expect(bestLap([])).toBeUndefined();
  expect(bestLap([laps[0], { ...laps[1], skipped: true }])).toBe(laps[0]);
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
    { start: 5.0004, end: 25.1236, distance: 300, sectors: [] },
    { start: 25.1236, end: 43, distance: 300, sectors: [] },
  ];
  expect(lapOf(laps, [5, 25.124])).toEqual({ index: 0, lap: laps[0], whole: true });
  expect(lapOf(laps, [30, 40])).toEqual({ index: 1, lap: laps[1], whole: false });
  expect(lapOf(laps, [20, 30])).toBeUndefined();
});

test("compares two laps as their times are shown, in tenths", () => {
  expect(lapGap({ start: 10, end: 63.39 }, { start: 0, end: 53.01 })).toBe(0.3);
  expect(lapGap({ start: 0, end: 53.01 }, { start: 10, end: 63.09 })).toBe(0);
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
  const laps = [{ start: 5, end: 94.5, distance: 900, sectors: [] }];
  expect(runFacts(run, 4321, laps).slice(2)).toEqual([
    { label: "Distance", value: "4.3", unit: "km" },
    { label: "Laps", value: "1, best 1:29.5" },
  ]);
});

test("says a run nobody named by its date alone in a picker, when GPS gave one", () => {
  const run = {
    id: 1,
    name: "log_0584.bin",
    startedAt: "2026-11-08T18:56:00Z",
    endedAt: "2026-11-08T19:00:00Z",
    gpsTime: true,
  };
  const options = runOptions([run, { ...run, name: "brake_test.bin" }, { ...run, gpsTime: false }]);
  expect(options.map(({ text }) => text)).toEqual([
    formatStarted(run),
    `brake_test, ${formatStarted(run)}`,
    "log_0584, No GPS time",
  ]);
});

test("names a part of a run by its lap when it is a whole one", () => {
  const laps = [{ start: 5, end: 25, distance: 300, sectors: [] }];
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

const lapWith = (start: number, end: number, ...sectors: Lap["sectors"]) => ({
  start,
  end,
  distance: 300,
  sectors,
});

test("compares the sectors of two laps in the tenths shown", () => {
  const lap = lapWith(30, 59.7, [30, 39.86], [39.86, 50.2], [50.2, 59.7]);
  const other = lapWith(0, 30, [0, 9.94], [9.94, 20], [20, 30]);
  expect(sectorGaps(lap, other)).toEqual([0, 0.2, -0.5]);
  expect(sectorGaps(lap, lapWith(0, 30, null, null, [20, 30]))).toEqual([null, null, -0.5]);
});

test("times each sector, but not the ones around a line the car missed", () => {
  const laps = [
    lapWith(0, 30, [0, 9], [9, 19], [19, 30]),
    lapWith(30, 58, [30, 40], [40, 48], [48, 58]),
    lapWith(58, 80, [58, 66], null, null),
  ];
  expect(laps.map(sectorTimes)).toEqual([
    [9, 10, 11],
    [10, 8, 10],
    [8, null, null],
  ]);
  expect(bestSectors(laps)).toEqual([8, 8, 10]);
  expect(sectorTimes(lapWith(0, 30))).toEqual([]);
  expect(bestSectors([])).toEqual([]);
  expect(bestSectors([{ ...laps[0], skipped: true }, laps[1]])).toEqual([10, 8, 10]);
  expect(sectorOf(laps[1], [40.0004, 48])).toBe(2);
  expect(sectorOf(laps[1], [30, 58])).toBe(0);
});

const there = Array.from({ length: 11 }, (_, i) => i);
const lon = [...there, ...there.toReversed()].map((step) => -73.4 + step * 1.28e-4);
const track = {
  time: [...there, ...there.map((step) => 20 + step * 2)],
  lat: lon.map(() => 45.5),
  lon,
  speed: [...there.map(() => 36), 0, ...there.slice(1).map(() => 18)],
  distance: [...there.map((step) => step * 10), ...there.map((step) => 100 + step * 10)],
};

test("puts lines at equal distances over a lap, and counts its stops", () => {
  const lap = { start: 0, end: 40, distance: 200, sectors: [] };
  expect(equalSectors(track, lap, 4)).toEqual(
    [5, 10, 16].map((fix) => ({ lat: 45.5, lon: track.lon[fix] })),
  );
  expect(stoppedTime(track, lap)).toBe(10);
});

test("averages the speed where the car drove more than once, without its stops", () => {
  const [, , out] = speedByPlace(track, 0, 10);
  expect(out).toBe(36);
  const both = speedByPlace(track, 0, 21);
  expect(both[2]).toBe(27);
  expect(both[11]).toBe(36);
  expect(speedScale(track)).toEqual([18, 36]);
});

test("a point is on a track within 30 m of a fix", () => {
  const track = { lat: [45.5, 45.501], lon: [-73.4, -73.4] };
  // At this latitude, 0.0003 degrees of longitude are 23 m, and 0.0005 are 39 m.
  expect(isOnTrack(track, { lat: 45.501, lon: -73.4003 })).toBe(true);
  expect(isOnTrack(track, { lat: 45.501, lon: -73.4005 })).toBe(false);
});

test("finds the lines of a track by its start line, the oldest first", () => {
  const fixes = { lat: [45.5, 45.501, 45.502], lon: [-73.4, -73.4, -73.4] };
  const elsewhere = { lines: [{ lat: 45.6, lon: -73.4 }] };
  const sectorOnly = {
    lines: [
      { lat: 45.6, lon: -73.4 },
      { lat: 45.501, lon: -73.4 },
    ],
  };
  const older = { lines: [{ lat: 45.501, lon: -73.4 }] };
  const newer = { lines: [{ lat: 45.502, lon: -73.4 }] };
  expect(trackOf([elsewhere, sectorOnly, older, newer], fixes)).toBe(older);
  expect(trackOf([elsewhere, sectorOnly], fixes)).toBeUndefined();
});

test("finds when the car first moved, past the speed a parked one shows", () => {
  const fixes = { lat: [], lon: [], distance: [], time: [2, 3, 4, 5] };
  expect(movedAt({ ...fixes, speed: [0, 4.2, 6, 12] })).toBe(4);
  expect(movedAt({ ...fixes, speed: [0, 4.2, 0, 0] })).toBe(0);
});

test("nobody would miss a short run in which the car stood still, unless someone named it", () => {
  const run = {
    name: "log_0412.bin",
    startedAt: "2026-11-08T14:31:00.000Z",
    endedAt: "2026-11-08T14:31:29.900Z",
    gpsTime: true,
    topSpeed: 4.2,
    driver: null,
  };
  expect(isForgettable(run)).toBe(true);
  expect(isForgettable({ ...run, name: "log_2026-11-08_14-31.bin", topSpeed: null })).toBe(true);
  expect(isForgettable({ ...run, endedAt: "2026-11-08T14:31:30.000Z" })).toBe(false);
  expect(isForgettable({ ...run, topSpeed: 6 })).toBe(false);
  expect(isForgettable({ ...run, name: "brake_test.bin" })).toBe(false);
  expect(isForgettable({ ...run, driver: "Remy" })).toBe(false);
});

test("reads a track sent as steps back to the same numbers", () => {
  const still = { per: 100, steps: [0, 0, 0] };
  const track = unpackTrack({
    time: { per: 1000, steps: [250, 200, 200] },
    lat: { per: 1e7, steps: [455048123, 12, -7] },
    lon: { per: 1e7, steps: [-735772001, 0, 9] },
    speed: still,
    distance: still,
  });
  expect(track.time).toEqual([0.25, 0.45, 0.65]);
  expect(track.lat).toEqual([45.5048123, 45.5048135, 45.5048128]);
  expect(track.lon).toEqual([-73.5772001, -73.5772001, -73.5771992]);
  expect(track.speed).toEqual([0, 0, 0]);
});
