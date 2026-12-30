import { asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { db, sql } from "../db/index.ts";
import { deleteRow, insertRow, updateRow } from "../db/rows.ts";
import { exportFormats, recordings, signals } from "../db/schema.ts";
import { calculate, checkSize, type Names, resolveNames } from "../formulas/calculate.ts";
import { HOLD_MS, type Series } from "../formulas/evaluate.ts";
import { msRange, notFound, samplesBetween, timesOf } from "../recordings/lookup.ts";
import { readStats } from "../recordings/stats.ts";
import { divisorOf, unitsOf } from "../recordings/units.ts";
import { idParam, inOrder, runIds, span, urlId, validated } from "../requests.ts";
import {
  type Cell,
  csvLine,
  type Decimal,
  type ExportRun,
  longHeadings,
  longRows,
  type Sample,
  wideRows,
} from "./csv.ts";
import { clockTime, type Per, readLapRows, shownTime } from "./laps.ts";

const TIMES = ["time", "utc"];

type Sheet = Pick<typeof exportFormats.$inferInsert, "name" | "columns" | "rows">;

function signalsOf(format: Pick<Sheet, "columns" | "rows">) {
  const names = format.columns.map((column) => column.signal);
  if ("per" in format.rows) return names;
  const signals = names.filter((name) => !TIMES.includes(name));
  return "signal" in format.rows ? [...signals, format.rows.signal] : signals;
}

const per = z.enum(["lap", "sector"]);

const sheet = z
  .object({
    name: z.string().trim().min(1).max(60),
    columns: z
      .array(
        z.object({
          signal: z.string().min(1),
          heading: z.string().trim().min(1).max(80),
          stat: z.enum(["mean", "max", "min"]).optional(),
        }),
      )
      .max(100),
    rows: z.union([
      z.object({ hz: z.number().int().min(1).max(1000) }),
      z.object({ signal: z.string().min(1) }),
      z.object({ per }),
    ]),
  })
  .refine(
    (format) => "per" in format.rows || (format.columns.length > 0 && signalsOf(format).length > 0),
    { message: "Add a signal" },
  );

const formatBody = sheet
  .safeExtend({ team: z.string().trim().min(1).max(40) })
  .superRefine(async (format, context) => {
    const { error } = await resolveNames(signalsOf(format));
    if (error) context.addIssue({ code: "custom", message: error });
  });

const formatJson = validated("json", formatBody);

const sheetText = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: "custom", message: "Unreadable format" });
      return z.NEVER;
    }
  })
  .pipe(sheet);

type Asked = { runs: number[]; from: number; to?: number };

function wholeOrOne<T extends z.ZodType<Asked>>(schema: T) {
  return inOrder(schema).refine(
    ({ runs, from, to }) => runs.length === 1 || (from === 0 && to === undefined),
    { message: "Only whole runs go together" },
  );
}

const asked = { runs: runIds(100), ...span };
const csvQuery = wholeOrOne(
  z.object({
    ...asked,
    format: z.union([z.literal("all"), urlId, sheetText]),
    decimal: z.enum([".", ","]).default("."),
    times: z.enum(["seconds", "clock"]).default("seconds"),
  }),
);
const readingsQuery = wholeOrOne(
  z.object({ ...asked, signal: z.string().min(1).optional(), per: per.optional() }),
);

const noFormat = { error: "No such format" };
const CURSOR_ROWS = 10_000;

function readSamples(id: number, canIds: number[] | null, fromMs: number, toMs: number) {
  return sql<Sample[]>`
    select round(date_part('epoch', time) * 1000), can_id, value from samples
    where ${samplesBetween(id, canIds, fromMs, toMs)}
    order by time
  `
    .values()
    .cursor(CURSOR_ROWS) as AsyncIterable<Sample[]>;
}

type Run = ExportRun & { id: number; endMs: number };
type Part = { from: number; to?: number };
type Written = Part & { decimal: Decimal; times: "seconds" | "clock" };

type Checked = { out: { query: Asked } };

/** Goes after the query's check. */
const withRuns = createMiddleware<{ Variables: { runs: Run[] } }, string, Checked>(
  async (c, next) => {
    const { runs } = c.req.valid("query");
    const found = await db
      .select()
      .from(recordings)
      .where(inArray(recordings.id, runs))
      .orderBy(asc(recordings.startedAt));
    if (found.length < runs.length) return c.json(notFound, 404);
    c.set(
      "runs",
      found.map((run) => ({ ...run, ...timesOf(run) })),
    );
    await next();
  },
);

function timesRead(run: Run, { from, to }: Part) {
  const span = msRange(run, from, to);
  return { span, fromMs: span.fromMs - HOLD_MS };
}

async function* allSignalsCsv(runs: Run[], part: Part, decimal: Decimal) {
  const withRun = runs.length > 1;
  yield csvLine(withRun ? ["run", ...longHeadings] : longHeadings, decimal);
  const rows = await db.select().from(signals);
  const info = new Map(
    rows.map(({ canId, units, ...row }) => [
      canId,
      { ...row, units: unitsOf(canId, units), divisor: divisorOf(canId) },
    ]),
  );
  for (const run of runs) {
    const { fromMs, toMs } = msRange(run, part.from, part.to);
    yield* longRows(readSamples(run.id, null, fromMs, toMs), run, info, withRun, decimal);
  }
}

/** Calculated samples are merged in as signal `-index - 1`, already in physical units. */
async function* withCalculated(batches: AsyncIterable<Sample[]> | Sample[][], outputs: Series[]) {
  if (outputs.length === 0) return yield* batches;
  const next = outputs.map(() => 0);
  const addUntil = (ms: number, merged: Sample[], most = Number.POSITIVE_INFINITY) => {
    while (merged.length < most) {
      let earliest = -1;
      outputs.forEach((output, index) => {
        const at = output.ms[next[index]];
        if (at <= ms && (earliest < 0 || at < outputs[earliest].ms[next[earliest]]))
          earliest = index;
      });
      if (earliest < 0) return;
      const i = next[earliest]++;
      merged.push([outputs[earliest].ms[i], -earliest - 1, outputs[earliest].values[i]]);
    }
  };
  for await (const batch of batches) {
    const merged: Sample[] = [];
    for (const sample of batch) {
      addUntil(sample[0], merged);
      merged.push(sample);
    }
    yield merged;
  }
  for (;;) {
    const rest: Sample[] = [];
    addUntil(Number.POSITIVE_INFINITY, rest, CURSOR_ROWS);
    if (rest.length === 0) return;
    yield rest;
  }
}

async function countReadings(run: Run, names: Names | undefined, part: Part) {
  const { fromMs, toMs } = msRange(run, part.from, part.to);
  if (names?.calculated.length) {
    const outputs = await calculate(run.id, names.calculated, names.canIds, fromMs, toMs);
    return [...outputs.values()].reduce((sum, { ms }) => sum + ms.length, 0);
  }
  const canIds = names ? [...names.canIds.values()] : null;
  const [{ count }] = await sql<{ count: number }[]>`
    select count(*)::int as count from samples where ${samplesBetween(run.id, canIds, fromMs, toMs)}
  `;
  return count;
}

function lapHeadings(per: Per, unit: string) {
  return per === "lap"
    ? ["Lap", `Lap time${unit}`, "Left out"]
    : ["Lap", "Sector", `Sector time${unit}`, "Left out"];
}

function timeCell(range: [number, number] | null, per: Per, { decimal, times }: Written) {
  if (!range) return null;
  const seconds = shownTime(range, per);
  return times === "clock" ? clockTime(seconds).replace(".", decimal) : seconds;
}

async function* lapsCsv(
  runs: Run[],
  columns: Sheet["columns"],
  per: Per,
  names: Names,
  written: Written,
) {
  const { decimal } = written;
  const withRun = runs.length > 1;
  const headings = lapHeadings(per, written.times === "clock" ? "" : " (s)");
  headings.push(...columns.map(({ heading }) => heading));
  yield csvLine(withRun ? ["Run", ...headings] : headings, decimal);
  for (const run of runs) {
    for (const { place, leftOut, range } of await readLapRows(run, per, written)) {
      // One query per row: TimescaleDB takes 60 times longer over times that come from a join.
      const stats = range && (await readStats(run.id, names, msRange(run, ...range)));
      const figures = columns.map(({ signal, stat = "mean" }) => {
        const value = stats?.[signal]?.[stat] ?? null;
        return stat === "mean" && value !== null ? Number(value.toPrecision(6)) : value;
      });
      const cells = [...place, timeCell(range, per, written), leftOut ? "yes" : "", ...figures];
      yield csvLine(withRun ? [run.name, ...cells] : cells, decimal);
    }
  }
}

async function* formatCsv(runs: Run[], format: Sheet, names: Names, written: Written) {
  if ("per" in format.rows)
    return yield* lapsCsv(runs, format.columns, format.rows.per, names, written);
  const { decimal, ...part } = written;
  const withRun = runs.length > 1;
  const headings = format.columns.map((column) => column.heading);
  yield csvLine(withRun ? ["Run", ...headings] : headings, decimal);
  const { canIds, plain, calculated } = names;
  const idOf = (signal: string) => {
    const index = calculated.findIndex(({ key }) => key === signal);
    return index < 0 ? (canIds.get(signal) as number) : -index - 1;
  };
  const cells = format.columns.map(({ signal }): Cell => {
    if (signal === "time" || signal === "utc") return signal;
    const canId = idOf(signal);
    return { canId, divisor: canId < 0 ? 1 : divisorOf(canId) };
  });
  const rows =
    "hz" in format.rows ? { stepMs: 1000 / format.rows.hz } : { canId: idOf(format.rows.signal) };
  const read = plain.map((name) => canIds.get(name) as number);
  for (const run of runs) {
    const { span, fromMs } = timesRead(run, part);
    const outputs = await calculate(run.id, calculated, canIds, fromMs, span.toMs);
    const samples = withCalculated(
      read.length ? readSamples(run.id, read, fromMs, span.toMs) : [],
      calculated.map(({ key }) => outputs.get(key) as Series),
    );
    yield* wideRows(samples, run, withRun ? ["run", ...cells] : cells, rows, span, decimal);
  }
}

function streamOf(chunks: AsyncGenerator<string>) {
  return new ReadableStream<string>({
    // A byte order mark: without it, Excel reads the file as ANSI and turns "°" into "Â°".
    start(controller) {
      controller.enqueue("\uFEFF");
    },
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
}

function fileName(runs: Run[], format: string, part: Part) {
  const slug = (text: string) =>
    text
      .replace(/\.bin$/i, "")
      .replace(/[^A-Za-z0-9-]+/g, "_")
      .replace(/^_|_$/g, "");
  const what = runs.length === 1 ? slug(runs[0].name) : `${runs.length}_runs`;
  const seconds = part.to === undefined ? "" : `_${Math.floor(part.from)}-${Math.ceil(part.to)}s`;
  return `${what}_${slug(format).toLowerCase()}${seconds}.csv`;
}

async function savedFormat(id: number): Promise<Sheet | undefined> {
  const [format] = await db.select().from(exportFormats).where(eq(exportFormats.id, id));
  return format;
}

export const exportRoutes = new Hono()
  .get("/formats", async (c) => {
    const rows = await db
      .select()
      .from(exportFormats)
      .orderBy(asc(exportFormats.team), asc(exportFormats.name));
    return c.json(rows);
  })
  .post("/formats", formatJson, async (c) =>
    c.json(await insertRow(exportFormats, c.req.valid("json")), 201),
  )
  .put("/formats/:id", idParam, formatJson, async (c) => {
    const saved = await updateRow(exportFormats, c.req.valid("param").id, c.req.valid("json"));
    return saved ? c.json(saved) : c.json(noFormat, 404);
  })
  .delete("/formats/:id", idParam, async (c) => {
    const deleted = await deleteRow(exportFormats, c.req.valid("param").id);
    return deleted ? c.body(null, 204) : c.json(noFormat, 404);
  })
  .get("/readings", validated("query", readingsQuery), withRuns, async (c) => {
    const { signal, per, ...part } = c.req.valid("query");
    const names = signal === undefined ? undefined : await resolveNames([signal]);
    if (names?.error) return c.json({ error: names.error }, 400);
    let count = 0;
    for (const run of c.var.runs) {
      count += per
        ? (await readLapRows(run, per, part)).length
        : await countReadings(run, names, part);
    }
    return c.json({ count });
  })
  .get("/csv", validated("query", csvQuery), withRuns, async (c) => {
    const { format: chosen, decimal, times, ...part } = c.req.valid("query");
    const { runs } = c.var;

    let body: AsyncGenerator<string>;
    let name = "Raw log";
    if (chosen === "all") {
      body = allSignalsCsv(runs, part, decimal);
    } else {
      const format = typeof chosen === "number" ? await savedFormat(chosen) : chosen;
      if (!format) return c.json(noFormat, 404);
      const names = await resolveNames(signalsOf(format));
      if (names.error) return c.json({ error: names.error }, 400);
      for (const run of runs) {
        const { span, fromMs } = timesRead(run, part);
        await checkSize(run.id, names.calculated, names.canIds, fromMs, span.toMs);
      }
      body = formatCsv(runs, format, names, { ...part, decimal, times });
      name = format.name;
    }

    return c.body(streamOf(body).pipeThrough(new TextEncoderStream()), 200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${fileName(runs, name, part)}"`,
    });
  });
