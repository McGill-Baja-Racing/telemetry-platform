import { inArray } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { db, sql } from "../db/index.ts";
import { formulas } from "../db/schema.ts";
import { canIdsOf, MAX_ID } from "../recordings/routes.ts";
import { divisorOf } from "../recordings/units.ts";
import { clip, evaluate, HOLD_MS, type Series } from "./evaluate.ts";
import { type Node, parseFormula, reachMs, signalsIn } from "./expression.ts";

/** A calculated signal as charts and exports name it, such as `calc_3`. */
export const formulaKey = (id: number | string) => `calc_${id}`;
const KEY = /^calc_(\d+)$/;

export type Calculated = { key: string; node: Node };

const calculatedOf = (row: typeof formulas.$inferSelect) => ({
  key: formulaKey(row.id),
  node: parseFormula(row.expression),
  units: row.units,
});

/**
 * The car signals and calculated signals named, as the API takes them, with the CAN ID of every car
 * signal they read, or an error naming the unknown ones.
 */
export async function resolveNames(names: string[]) {
  const ids = names
    .flatMap((name) => KEY.exec(name)?.[1] ?? [])
    .map(Number)
    .filter((id) => id <= MAX_ID);
  const rows = ids.length ? await db.select().from(formulas).where(inArray(formulas.id, ids)) : [];
  const calculated = rows.map(calculatedOf);
  const plain = names.filter((name) => !KEY.test(name));
  const read = calculated.flatMap(({ node }) => signalsIn(node));
  const { canIds, error } = await canIdsOf([...new Set([...plain, ...read])]);
  const missing = names.filter((name) => KEY.test(name) && !calculated.some((c) => c.key === name));
  const unknown = missing.length ? `Unknown signals: ${missing.join(", ")}` : null;
  return { names, canIds, plain, calculated, error: error ?? unknown };
}

/** Every calculated signal. */
export async function readCalculated() {
  return (await db.select().from(formulas).orderBy(formulas.id)).map(calculatedOf);
}

/** The ones of `list` a recording has every signal of, listed as its own signals are. */
export async function calculatedFrom(recorded: Set<string>, list = readCalculated()) {
  return (await list)
    .filter(({ node }) => signalsIn(node).every((name) => recorded.has(name)))
    .map(({ key, units }) => ({ name: key, node: "calculated", units }));
}

/**
 * The most samples a calculation reads: a few signals over a whole 14 h run, about 2 s of reading.
 * Past it, the range has to be shorter.
 */
const MOST_READ = 10_000_000;

/** Each signal's samples in physical units between two times, by CAN ID. */
async function readSignals(recordingId: number, canIds: number[], fromMs: number, toMs: number) {
  const where = sql`
    recording_id = ${recordingId} and can_id in ${sql(canIds)}
    and time between ${new Date(fromMs).toISOString()}::timestamptz
      and ${new Date(toMs).toISOString()}::timestamptz
  `;
  const counts = await sql<{ can_id: number; count: number }[]>`
    select can_id, count(*)::int as count from samples where ${where} group by can_id
  `;
  if (counts.reduce((sum, { count }) => sum + count, 0) > MOST_READ) {
    const error = { error: "Too many samples to calculate here: pick a shorter part of the run" };
    throw new HTTPException(400, { res: Response.json(error, { status: 400 }) });
  }
  const read = new Map(
    canIds.map((canId) => {
      const count = counts.find((each) => each.can_id === canId)?.count ?? 0;
      return [canId, { ms: new Float64Array(count), values: new Float64Array(count), length: 0 }];
    }),
  );
  const batches = sql`select round(date_part('epoch', time) * 1000), can_id, value from samples
    where ${where} order by can_id, time`
    .values()
    .cursor(50_000) as AsyncIterable<[ms: number, canId: number, value: number][]>;
  for await (const batch of batches) {
    for (const [ms, canId, value] of batch) {
      const signal = read.get(canId);
      if (!signal || signal.length === signal.ms.length) continue;
      signal.ms[signal.length] = ms;
      signal.values[signal.length++] = value / divisorOf(canId);
    }
  }
  return new Map(
    [...read].map(([canId, { ms, values, length }]): [number, Series] => [
      canId,
      { ms: ms.subarray(0, length), values: values.subarray(0, length) },
    ]),
  );
}

/**
 * Each calculated signal's samples from `fromMs` to `toMs` of a recording, read with what comes
 * just before and after, which a held value or `smooth` needs.
 *
 * ponytail: reads every sample of the signals it uses, up to `MOST_READ`: 1.6 s for two signals
 * over the 14 h run 453, against 0.07 s for them alone. Per-second means kept by the import would
 * make long ranges fast.
 */
export async function calculate(
  recordingId: number,
  list: Calculated[],
  canIds: Map<string, number>,
  fromMs: number,
  toMs: number,
) {
  if (list.length === 0) return new Map<string, Series>();
  // A few seconds for values held through more than one step, such as `derivative(a) * b`.
  const reach = 3 * HOLD_MS + Math.max(...list.map(({ node }) => reachMs(node)));
  const names = [...new Set(list.flatMap(({ node }) => signalsIn(node)))];
  const read = await readSignals(
    recordingId,
    names.map((name) => canIds.get(name) as number),
    fromMs - reach,
    toMs + reach,
  );
  const signals = new Map(
    names.map((name) => [name, read.get(canIds.get(name) as number) as Series]),
  );
  return new Map(
    list.map(({ key, node }) => [key, clip(evaluate(node, signals) as Series, fromMs, toMs)]),
  );
}

/** Reads a formula as typed, or tells why it cannot be calculated. */
export async function checkFormula(expression: string) {
  let node: Node;
  try {
    node = parseFormula(expression);
  } catch (error) {
    return { error: (error as Error).message };
  }
  const read = signalsIn(node);
  if (read.length === 0) return { error: "Use at least one signal, such as engine_rpm" };
  const { canIds, error } = await canIdsOf(read);
  return error ? { error } : { node, canIds };
}
