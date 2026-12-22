import { expect, test } from "vitest";
import { spectrum } from "./spectrum.ts";

const peak = (hz: number[], amplitudes: number[]) => {
  const index = amplitudes.indexOf(Math.max(...amplitudes));
  return { hz: hz[index], amplitude: amplitudes[index] };
};

test("finds each line's frequency and amplitude, whatever its sample rate", () => {
  // 10 s of a 5 Hz sine at 100 Hz, and of a 2 Hz sine at 50 Hz, on one time axis.
  const time = Array.from({ length: 1001 }, (_, i) => i / 100);
  const fast = time.map((t) => 2 * Math.sin(2 * Math.PI * 5 * t) + 7);
  const slow = time.map((t, i) => (i % 2 === 0 ? Math.sin(2 * Math.PI * 2 * t) : null));
  const result = spectrum(time, [fast, slow]);
  if (!result) throw new Error("No spectrum");

  expect(result.hz.at(-1)).toBeCloseTo(50, 5);
  const five = peak(result.hz, result.amplitudes[0]);
  expect(five.hz).toBeCloseTo(5, 1);
  expect(five.amplitude).toBeGreaterThan(1.6);
  expect(five.amplitude).toBeLessThan(2.05);
  expect(peak(result.hz, result.amplitudes[1]).hz).toBeCloseTo(2, 1);
});

test("has nothing to say about a handful of samples", () => {
  expect(spectrum([0, 0.1, 0.2], [[1, 2, 3]])).toBeNull();
});
