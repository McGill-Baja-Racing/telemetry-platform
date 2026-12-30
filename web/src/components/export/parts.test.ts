import { expect, test } from "vitest";
import { partKey, partsOf, rowsAt, runsText } from "./parts.ts";

const runOf = (id: number, startedAt: string, seconds: number, more = {}) => ({
  id,
  name: `log_${id}.bin`,
  startedAt,
  endedAt: new Date(Date.parse(startedAt) + seconds * 1000).toISOString(),
  gpsTime: true,
  archived: false,
  ...more,
});
const run = runOf(1, "2025-11-08T15:00:00.000Z", 100.5);
const lapOf = (start: number, end: number) => ({ start, end, distance: 400, sectors: [] });
const laps = [lapOf(10, 40), lapOf(40, 65.25), lapOf(65.25, 99)];

test("offers the whole run, its test day and its laps, the best one named", () => {
  const others = [
    run,
    runOf(2, "2025-11-08T16:00:00.000Z", 10),
    runOf(3, "2025-11-08T17:00:00.000Z", 10, { archived: true }),
    runOf(4, "2025-11-12T15:00:00.000Z", 10),
  ];
  const parts = partsOf(run, others, laps, null);
  expect(parts.map(({ label }) => label)).toEqual([
    "Whole run",
    "Nov 8, 2025, all 2 runs",
    "Lap 1",
    "Lap 2, the best",
    "Lap 3",
  ]);
  expect(parts[1].runs.map(({ id }) => id)).toEqual([1, 2]);
  expect(parts[3]).toMatchObject({ aside: "0:25.2", range: [40, 65.25], group: "Laps" });
});

test("offers the part shown on the run's page once, a lap or not", () => {
  const labels = (shown: [number, number]) =>
    partsOf(run, [run], laps, shown).map(({ label }) => label);
  expect(labels([12, 20])).toEqual([
    "Whole run",
    "0:12 to 0:20",
    "Lap 1",
    "Lap 2, the best",
    "Lap 3",
  ]);
  expect(labels([40, 65.25])).toEqual(["Whole run", "Lap 1", "Lap 2, the best", "Lap 3"]);
  expect(partKey([40, 65.25])).toBe(partsOf(run, [run], laps, null)[2].value);
});

test("counts the rows as the server writes them, the first at the start", () => {
  expect(rowsAt(10, { runs: [run], range: null })).toBe(1006);
  expect(rowsAt(10, { runs: [run, run], range: null })).toBe(2012);
  expect(rowsAt(10, { runs: [run], range: [0.1, 0.3] })).toBe(3);
});

test("says how many runs and which days", () => {
  const later = runOf(2, "2025-11-12T15:00:00.000Z", 10);
  expect(runsText([later, run])).toMatch(/^2, Nov 8\s–\s12, 2025$/u);
  expect(runsText([run, { ...later, gpsTime: false }])).toBe("2");
});
