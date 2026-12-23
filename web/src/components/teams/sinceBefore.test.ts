import { expect, test } from "vitest";
import { lastAlike, sinceText, type TeamFigure } from "./sinceBefore.ts";

/** Two places 12 km apart. */
const [shore, campus] = [
  { lat: 45.524, lon: -73.422 },
  { lat: 45.505, lon: -73.576 },
];

const start = (value: number | null, place = shore): TeamFigure => ({
  label: "To 30 km/h",
  value,
  digits: 1,
  like: { place },
});
const rpm = (value: number | null, from: string): TeamFigure => ({
  label: "Engine speed",
  value,
  digits: 0,
  like: { from },
});
const top: TeamFigure = { label: "Top speed", value: 44, digits: 1 };

test("each figure is set against the last day with one like it", async () => {
  const days = [
    { day: "2026-11-01", figures: [start(null), rpm(3400, "engine"), top] },
    { day: "2026-10-31", figures: [start(4, campus), rpm(3100, "aim"), top] },
    { day: "2026-10-30", figures: [start(2.57), rpm(3000, "aim"), top] },
    { day: "2026-09-27", figures: [start(9), rpm(9, "aim"), top] },
  ];
  const read: string[] = [];
  const found = await lastAlike(
    [start(5.46), rpm(3138, "aim"), top],
    days,
    async ({ day, figures }) => {
      read.push(day);
      return figures;
    },
  );
  // A day without a start, then a start elsewhere, are passed over; so is the other sensor.
  expect(found).toEqual({
    "To 30 km/h": { value: 2.57, day: "2026-10-30" },
    "Engine speed": { value: 3100, day: "2026-10-31" },
  });
  expect(read).toEqual(["2026-11-01", "2026-10-31", "2026-10-30"]);
});

test("there is nothing to set it against without a day with a figure like it", async () => {
  const days = [{ day: "2026-11-01" }];
  const elsewhere = async () => [start(3, campus)];
  expect(await lastAlike([start(5)], days, elsewhere)).toEqual({});
  expect(sinceText(start(5), undefined)).toBe("");
});

test("the change is the one between the two values as shown", () => {
  const past = { value: 2.57, day: "2000-11-01" };
  // 5.5 and 2.6 are what the pages show, though 5.46 - 2.57 is 2.89.
  expect(sinceText(start(5.46), past)).toBe("+2.9 vs Nov 1, 2000");
  expect(sinceText(start(2.55), past)).toBe("0.0 vs Nov 1, 2000");
});
