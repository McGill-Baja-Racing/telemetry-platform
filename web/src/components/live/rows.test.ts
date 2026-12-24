import { expect, test } from "vitest";
import { grownTrack, keptRows, liveSamples } from "./rows.ts";

const row = (seconds: number, values = {}) => ({ at: 1_000_000 + seconds * 1000, values });

test("rows are kept for two minutes, and start over when the server's clock goes back", () => {
  const rows = [row(0), row(60)];
  expect(keptRows(rows, row(120))).toEqual([row(0), row(60), row(120)]);
  expect(keptRows(rows, row(121))).toEqual([row(60), row(121)]);
  expect(keptRows(rows, row(30))).toEqual([row(30)]);
});

test("charts get the window asked for, with a hole where a signal sent nothing", () => {
  const rows = [row(0, { speed: 1 }), row(20, { speed: 2 }), row(25, {}), row(30, { rpm: 9 })];
  expect(liveSamples(rows, 10, ["speed", "rpm"])).toEqual({
    time: [-10, -5, 0],
    values: { speed: [2, null, null], rpm: [null, null, 9] },
  });
  expect(liveSamples([], 10, ["speed"])).toEqual({ time: [], values: { speed: [] } });
});

test("the track grows from its last point, and starts over with a new recording", () => {
  const track = { lat: [45, 46], lon: [-73, -74], starts: [true, false] };
  expect(grownTrack(track, { from: 2, lat: [47], lon: [-75], starts: [true] })).toEqual({
    lat: [45, 46, 47],
    lon: [-73, -74, -75],
    starts: [true, false, true],
  });
  const none = { lat: [], lon: [], starts: [] };
  expect(grownTrack(track, { from: 0, ...none })).toEqual(none);
});
