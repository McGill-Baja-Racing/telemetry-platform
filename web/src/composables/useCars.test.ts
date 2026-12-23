import { expect, test } from "vitest";
import { carOf } from "./useCars.ts";

test("a run belongs to the car in use on its day, or on the day of its import without GPS time", () => {
  const old = { name: "2026 car", since: "2026-01-01" };
  const next = { name: "2027 car", since: "2027-05-01" };
  const cars = [old, next];
  const imported = { importedAt: "2027-05-03T12:00:00" };

  expect(carOf(cars, { startedAt: "2027-04-30T23:59:00", gpsTime: true, ...imported })).toBe(old);
  expect(carOf(cars, { startedAt: "2027-05-01T00:00:00" })).toBe(next);
  expect(carOf(cars, { startedAt: "1970-01-01T00:00:02Z", gpsTime: false, ...imported })).toBe(
    next,
  );
  expect(carOf(cars, { startedAt: "2025-06-01T12:00:00" })).toBe(old);
});
