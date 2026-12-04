import type { Node } from "./expression.ts";

/** Samples in time order: milliseconds since 1970, and values in physical units. */
export type Series = { ms: Float64Array; values: Float64Array };

/**
 * A value older than this is left empty rather than repeated, so a node that stopped sending does
 * not look steady. GPS fixes come five times a second.
 */
export const HOLD_MS = 1000;

type Value = Series | number;

const operators = {
  "+": (a: number, b: number) => a + b,
  "-": (a: number, b: number) => a - b,
  "*": (a: number, b: number) => a * b,
  "/": (a: number, b: number) => a / b,
  "^": (a: number, b: number) => a ** b,
  "<": (a: number, b: number) => Number(a < b),
  "<=": (a: number, b: number) => Number(a <= b),
  ">": (a: number, b: number) => Number(a > b),
  ">=": (a: number, b: number) => Number(a >= b),
};

/**
 * Gathers up to `size` samples, keeping those whose value is a number: a division by zero leaves a
 * gap, not a spike.
 */
function gather(size: number) {
  const ms = new Float64Array(size);
  const values = new Float64Array(size);
  let count = 0;
  return {
    add(time: number, value: number) {
      if (!Number.isFinite(value)) return;
      ms[count] = time;
      values[count++] = value;
    },
    series: (): Series => ({ ms: ms.subarray(0, count), values: values.subarray(0, count) }),
  };
}

function each(value: Value, f: (value: number) => number): Value {
  if (typeof value === "number") return f(value);
  const out = gather(value.ms.length);
  for (const [i, ms] of value.ms.entries()) out.add(ms, f(value.values[i]));
  return out.series();
}

/**
 * `f` of two signals at every time either has a sample, each holding its last value up to
 * `HOLD_MS`, as the wide CSV export lines them up.
 */
function align(a: Series, b: Series, f: (a: number, b: number) => number): Series {
  const out = gather(a.ms.length + b.ms.length);
  let [i, j, lastA, lastB] = [0, 0, -1, -1];
  while (i < a.ms.length || j < b.ms.length) {
    const time = Math.min(a.ms[i] ?? Number.POSITIVE_INFINITY, b.ms[j] ?? Number.POSITIVE_INFINITY);
    while (a.ms[i] === time) lastA = i++;
    while (b.ms[j] === time) lastB = j++;
    const held =
      lastA >= 0 && lastB >= 0 && time - a.ms[lastA] <= HOLD_MS && time - b.ms[lastB] <= HOLD_MS;
    if (held) out.add(time, f(a.values[lastA], b.values[lastB]));
  }
  return out.series();
}

function combine(a: Value, b: Value, f: (a: number, b: number) => number): Value {
  if (typeof a === "number") return each(b, (value) => f(a, value));
  if (typeof b === "number") return each(a, (value) => f(value, b));
  return align(a, b, f);
}

/** Change per second between samples, at the later one. A gap longer than `HOLD_MS` has none. */
function derivative(series: Series): Series {
  const out = gather(series.ms.length);
  for (let i = 1; i < series.ms.length; i++) {
    const elapsed = series.ms[i] - series.ms[i - 1];
    if (elapsed > 0 && elapsed <= HOLD_MS) {
      out.add(series.ms[i], ((series.values[i] - series.values[i - 1]) * 1000) / elapsed);
    }
  }
  return out.series();
}

/** The mean of the samples within half of `windowMs` of each one, so peaks do not shift in time. */
function smooth(series: Series, windowMs: number): Series {
  const values = new Float64Array(series.ms.length);
  let [first, next, sum] = [0, 0, 0];
  for (let i = 0; i < series.ms.length; i++) {
    for (; next < series.ms.length && series.ms[next] <= series.ms[i] + windowMs / 2; next++) {
      sum += series.values[next];
    }
    for (; series.ms[first] < series.ms[i] - windowMs / 2; first++) sum -= series.values[first];
    values[i] = sum / (next - first);
  }
  return { ms: series.ms, values };
}

/** A formula's value: a number when it reads no signal, else a series. */
export function evaluate(node: Node, signals: Map<string, Series>): Value {
  if (node.kind === "number") return node.value;
  if (node.kind === "signal") {
    const series = signals.get(node.name);
    if (!series) throw new Error(`No samples given for ${node.name}`);
    return series;
  }
  if (node.kind === "negate") return each(evaluate(node.arg, signals), (value) => -value);
  if (node.kind === "operator") {
    const [left, right] = [evaluate(node.left, signals), evaluate(node.right, signals)];
    return combine(left, right, operators[node.op]);
  }
  const args = node.args.map((arg) => evaluate(arg, signals));
  const [first] = args;
  switch (node.fn) {
    case "abs":
      return each(first, Math.abs);
    case "sqrt":
      return each(first, Math.sqrt);
    case "min":
      return args.reduce((a, b) => combine(a, b, Math.min));
    case "max":
      return args.reduce((a, b) => combine(a, b, Math.max));
    case "derivative":
      return typeof first === "number" ? 0 : derivative(first);
    case "smooth":
      return typeof first === "number" ? first : smooth(first, (args[1] as number) * 1000);
    case "if":
      return combine(first, args[1], (condition, value) => (condition ? value : Number.NaN));
  }
}

/** The samples from `fromMs` to `toMs`. */
export function clip(series: Series, fromMs: number, toMs: number): Series {
  const start = series.ms.findIndex((ms) => ms >= fromMs);
  if (start < 0) return { ms: new Float64Array(), values: new Float64Array() };
  let end = start;
  while (end < series.ms.length && series.ms[end] <= toMs) end++;
  return { ms: series.ms.subarray(start, end), values: series.values.subarray(start, end) };
}
