import { and, avg, between, eq, inArray, max, min } from "drizzle-orm";
import { Hono } from "hono";
import { db } from "../db/index.ts";
import { samples } from "../db/schema.ts";
import { calculate, type Names } from "../formulas/calculate.ts";
import { idParam, validated } from "../requests.ts";
import { msRange, withTimes } from "./lookup.ts";
import { rangeQuery } from "./routes.ts";
import { divisorOf } from "./units.ts";

type Stats = { min: number; max: number; mean: number };

function statsOf(values: Float64Array): Stats {
  let [min, max, sum] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0];
  for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
    sum += value;
  }
  return { min, max, mean: sum / values.length };
}

/** Null for a signal without a reading there. */
export async function readStats(
  id: number,
  { names, canIds, plain, calculated }: Names,
  { fromMs, toMs }: ReturnType<typeof msRange>,
) {
  const outputs = await calculate(id, calculated, canIds, fromMs, toMs);
  const rows = await db
    .select({
      canId: samples.canId,
      min: min(samples.value),
      max: max(samples.value),
      mean: avg(samples.value).mapWith(Number),
    })
    .from(samples)
    .where(
      and(
        eq(samples.recordingId, id),
        inArray(
          samples.canId,
          plain.map((name) => canIds.get(name) as number),
        ),
        between(samples.time, new Date(fromMs), new Date(toMs)),
      ),
    )
    .groupBy(samples.canId);

  const byCanId = new Map(rows.map((row) => [row.canId, row]));
  const stats = names.map((name): [string, Stats | null] => {
    const output = outputs.get(name);
    if (output) return [name, output.ms.length ? statsOf(output.values) : null];
    const canId = canIds.get(name) as number;
    const row = byCanId.get(canId);
    if (!row || row.min === null || row.max === null) return [name, null];
    const divisor = divisorOf(canId);
    return [name, { min: row.min / divisor, max: row.max / divisor, mean: row.mean / divisor }];
  });
  return Object.fromEntries(stats);
}

export const statsRoutes = new Hono().get(
  "/:id/stats",
  idParam,
  withTimes,
  validated("query", rangeQuery),
  async (c) => {
    const { signals, from, to } = c.req.valid("query");
    const range = msRange(c.var.times, from, to);
    return c.json(await readStats(c.req.valid("param").id, signals, range));
  },
);
