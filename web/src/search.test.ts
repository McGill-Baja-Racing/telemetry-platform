import { expect, test } from "vitest";
import { matches } from "./search.ts";

const run = "testing-endurance-1h.bin Dimanche 18 février 2026, 13:50";

test("every word has to be there, in any order", () => {
  expect(matches(run, "2026 endurance")).toBe(true);
  expect(matches(run, "endurance slalom")).toBe(false);
  expect(matches(run, "")).toBe(true);
});

test("accents and capitals do not matter, and a day is not part of another number", () => {
  expect(matches(run, "18 FEVRIER, 2026")).toBe(true);
  expect(matches(run, "8 février")).toBe(false);
});
