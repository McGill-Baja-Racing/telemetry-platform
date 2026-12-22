import { expect, test } from "vitest";
import { evaluate, type Series } from "./evaluate.ts";
import { parseFormula, reachMs, signalsIn } from "./expression.ts";

const series = (ms: number[], values: number[]): Series => ({
  ms: Float64Array.from(ms),
  values: Float64Array.from(values),
});
const plain = ({ ms, values }: Series) => ({ ms: [...ms], values: [...values] });

test("reads operators in the usual order, and tells what is wrong", () => {
  const signals = new Map<string, Series>();
  expect(evaluate(parseFormula("2 + 3 * 4 ^ 2 / 8"), signals)).toBe(8);
  expect(evaluate(parseFormula("-2 ^ 2 - (1 - 4)"), signals)).toBe(-1);
  expect(evaluate(parseFormula("2 ^ 3 ^ 2"), signals)).toBe(512);
  expect(evaluate(parseFormula("max(1, abs(-7), sqrt(16)) - min(.5e1, 9)"), signals)).toBe(2);

  expect(evaluate(parseFormula("1 + 2 > 2 * 1"), signals)).toBe(1);
  expect(evaluate(parseFormula("3 <= 2"), signals)).toBe(0);

  expect(() => parseFormula("engine_rpm / (bearing_rpm")).toThrow('Missing ")"');
  expect(() => parseFormula("engine_rpm bearing_rpm")).toThrow('Unexpected "bearing_rpm"');
  expect(() => parseFormula("engine_rpm % 2")).toThrow('Unexpected "%"');
  expect(() => parseFormula("avg(engine_rpm)")).toThrow("Unknown function avg");
  expect(() => parseFormula("abs(1, 2)")).toThrow("abs takes 1 value");
  expect(() => parseFormula("smooth(engine_rpm, gps_speed)")).toThrow("up to 600 seconds");
  expect(() => parseFormula("smooth(engine_rpm, 1e400)")).toThrow("up to 600 seconds");
  expect(() => parseFormula("toString(engine_rpm)")).toThrow("Unknown function toString");
  expect(() => parseFormula("engine_rpm constructor")).toThrow('Unexpected "constructor"');
  expect(() => parseFormula("engine_rpm *")).toThrow("ends too soon");
});

test("lists the signals read, and how far around a time they are read", () => {
  const node = parseFormula("smooth(derivative(a), 0.2) / max(a, smooth(b, 1))");
  expect(signalsIn(node)).toEqual(["a", "b"]);
  expect(reachMs(node)).toBe(500);
});

test("lines signals up by holding each one's last value up to a second", () => {
  const signals = new Map([
    ["a", series([0, 100, 200, 3000], [10, 20, 30, 40])],
    ["b", series([50, 150, 1500], [2, 4, 5])],
  ]);
  // At 1500 ms, a's last value is 1.3 s old, and at 3000 ms b's is: no value then.
  expect(plain(evaluate(parseFormula("a / b"), signals) as Series)).toEqual({
    ms: [50, 100, 150, 200],
    values: [5, 10, 5, 7.5],
  });
  // A division by zero leaves a gap.
  const zero = new Map([["a", series([0, 10, 20], [1, 0, 2])]]);
  expect(plain(evaluate(parseFormula("1 / a"), zero) as Series).ms).toEqual([0, 20]);
});

test("takes the change per second, and smooths around each sample", () => {
  const signals = new Map([["a", series([0, 100, 200, 300, 2000], [0, 1, 3, 3, 5])]]);
  expect(plain(evaluate(parseFormula("derivative(a)"), signals) as Series)).toEqual({
    ms: [100, 200, 300],
    values: [10, 20, 0],
  });
  expect(plain(evaluate(parseFormula("smooth(a, 0.2)"), signals) as Series).values).toEqual([
    0.5,
    4 / 3,
    7 / 3,
    3,
    5,
  ]);
});

test("keeps a value only while its condition holds", () => {
  const signals = new Map([
    ["speed", series([0, 100, 200, 300], [0, 4, 6, 2])],
    ["rpm", series([0, 100, 200, 300], [1800, 2400, 3000, 2000])],
  ]);
  expect(plain(evaluate(parseFormula("if(speed > 3, rpm / speed)"), signals) as Series)).toEqual({
    ms: [100, 200],
    values: [600, 500],
  });
});
