import { expect, test } from "vitest";
import { clockTime, rowsOf, shownTime } from "./laps.ts";

const laps = [
  { start: 5, end: 25.2496, distance: 300, sectors: [[5, 15] as [number, number], null] },
  { start: 25.2496, end: 45, distance: 300, sectors: [null, null] },
];
const whole = { from: 0 };

test("has a row for each lap or sector, the missed ones and those left out included", () => {
  expect(rowsOf(laps, [30], "lap", whole)).toEqual([
    { place: [1], leftOut: false, range: [5, 25.2496] },
    { place: [2], leftOut: true, range: [25.2496, 45] },
  ]);
  expect(rowsOf(laps, [30], "sector", whole)).toEqual([
    { place: [1, 1], leftOut: false, range: [5, 15] },
    { place: [1, 2], leftOut: false, range: null },
    { place: [2, 1], leftOut: true, range: null },
    { place: [2, 2], leftOut: true, range: null },
  ]);
  expect(rowsOf([{ ...laps[0], sectors: [] }], [], "sector", whole)).toEqual([]);
});

test("keeps the laps and sectors whole in the part asked, as a page's address rounds it", () => {
  const places = (per: "lap" | "sector", from: number, to: number) =>
    rowsOf(laps, [], per, { from, to }).map(({ place }) => place);
  expect(places("lap", 25.25, 45)).toEqual([[2]]);
  expect(places("lap", 5, 44)).toEqual([[1]]);
  expect(places("lap", 6, 44)).toEqual([]);
  expect(places("sector", 5, 15)).toEqual([[1, 1]]);
});

test("gives the times the run's page shows", () => {
  expect(shownTime([5, 25.2796], "lap")).toBe(20.2);
  expect(shownTime([5, 25.2796], "sector")).toBe(20.3);
  expect([9.4, 60, 71.8, 119.9].map(clockTime)).toEqual(["0:09.4", "1:00.0", "1:11.8", "1:59.9"]);
});
