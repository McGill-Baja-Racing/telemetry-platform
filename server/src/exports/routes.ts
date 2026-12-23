import { asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db, sql } from "../db/index.ts";
import { exportFormats, recordings, signals } from "../db/schema.ts";
import { calculate, resolveNames } from "../formulas/calculate.ts";
import { HOLD_MS, type Series } from "../formulas/evaluate.ts";
import {
  idParam,
  inOrder,
  MAX_ID,
  msRange,
  notFound,
  partOfOneRun,
  runIds,
  span,
  validated,
} from "../recordings/routes.ts";
import { divisorOf, unitsOf } from "../recordings/units.ts";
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

const TIMES = ["time", "utc"];

type Format = typeof exportFormats.$inferInsert;

/** The signals a format reads, other than times. */
function signalsOf(format: Pick<Format, "columns" | "rows">) {
  const names = format.columns
    .map((column) => column.signal)
    .filter((name) => !TIMES.includes(name));
  return "signal" in format.rows ? [...names, format.rows.signal] : names;
}

const formatBody = z
  .object({
    name: z.string().trim().min(1).max(60),
    team: z.string().trim().min(1).max(40),
    columns: z
      .array(z.object({ signal: z.string().min(1), heading: z.string().trim().min(1).max(80) }))
      .min(1)
      .max(100),
    rows: z.union([
      z.object({ hz: z.number().int().min(1).max(1000) }),
      z.object({ signal: z.string().min(1) }),
    ]),
  })
  .refine((format) => signalsOf(format).length > 0, { message: "Add a signal" })
  .superRefine(async (format, context) => {
    const { error } = await resolveNames(signalsOf(format));
    if (error) context.addIssue({ code: "custom", message: error });
  });

const formatJson = validated("json", formatBody);

const csvQuery = inOrder(
  z.object({
    runs: runIds(100),
    /** A saved format's id, or `all` for every sample of every signal. */
    format: z.union([z.literal("all"), z.coerce.number().int().positive().max(MAX_ID)]),
    decimal: z.enum([".", ","]).default("."),
    ...span,
  }),
).refine(...partOfOneRun);

const noFormat = { error: "No such format" };
const CURSOR_ROWS = 10_000;

/** The samples of a run between two times, in time order; every signal's when `canIds` is null. */
function readSamples(id: number, canIds: number[] | null, fromMs: number, toMs: number) {
  return sql<Sample[]>`
    select (extract(epoch from time) * 1000)::float8, can_id, value from samples
    where recording_id = ${id} ${canIds ? sql`and can_id in ${sql(canIds)}` : sql``}
      and time between ${new Date(fromMs).toISOString()}::timestamptz
        and ${new Date(toMs).toISOString()}::timestamptz
    order by time
  `
    .values()
    .cursor(CURSOR_ROWS) as AsyncIterable<Sample[]>;
}

type Run = ExportRun & { id: number; endMs: number };
type Part = { from: number; to?: number };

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

type Names = Awaited<ReturnType<typeof resolveNames>>;

/**
 * Merges each calculated signal's samples, as signal `-index - 1` already in physical units, into
 * the samples read, in time order.
 */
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

async function* formatCsv(runs: Run[], format: Format, names: Names, part: Part, decimal: Decimal) {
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
    const span = msRange(run, part.from, part.to);
    const fromMs = span.fromMs - HOLD_MS;
    const outputs = await calculate(run.id, calculated, canIds, fromMs, span.toMs);
    const samples = withCalculated(
      read.length ? readSamples(run.id, read, fromMs, span.toMs) : [],
      calculated.map(({ key }) => outputs.get(key) as Series),
    );
    yield* wideRows(samples, run, withRun ? ["run", ...cells] : cells, rows, span, decimal);
  }
}

/** Reads the next chunk only when the download wants it, and stops reading if it is cancelled. */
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

/** Such as `log_0584_powertrain_512-601s.csv`. */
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

export const exportRoutes = new Hono()
  .get("/formats", async (c) => {
    const rows = await db
      .select()
      .from(exportFormats)
      .orderBy(asc(exportFormats.team), asc(exportFormats.name));
    return c.json(rows);
  })
  .post("/formats", formatJson, async (c) => {
    const [saved] = await db.insert(exportFormats).values(c.req.valid("json")).returning();
    return c.json(saved, 201);
  })
  .put("/formats/:id", idParam, formatJson, async (c) => {
    const [saved] = await db
      .update(exportFormats)
      .set(c.req.valid("json"))
      .where(eq(exportFormats.id, c.req.valid("param").id))
      .returning();
    return saved ? c.json(saved) : c.json(noFormat, 404);
  })
  .delete("/formats/:id", idParam, async (c) => {
    const [deleted] = await db
      .delete(exportFormats)
      .where(eq(exportFormats.id, c.req.valid("param").id))
      .returning({ id: exportFormats.id });
    return deleted ? c.body(null, 204) : c.json(noFormat, 404);
  })
  /**
   * Streams the CSV as it is read, so a whole day of runs starts downloading at once. An error
   * midway aborts the download, rather than leave a file that looks complete.
   */
  .get("/csv", validated("query", csvQuery), async (c) => {
    const { runs: ids, format: formatId, decimal, ...part } = c.req.valid("query");
    const found = await db
      .select()
      .from(recordings)
      .where(inArray(recordings.id, ids))
      .orderBy(asc(recordings.startedAt));
    if (found.length < ids.length) return c.json(notFound, 404);
    const runs = found.map((run) => ({
      ...run,
      startMs: run.startedAt.getTime(),
      endMs: run.endedAt.getTime(),
    }));

    let body: AsyncGenerator<string>;
    let name = "All signals";
    if (formatId === "all") {
      body = allSignalsCsv(runs, part, decimal);
    } else {
      const [format] = await db.select().from(exportFormats).where(eq(exportFormats.id, formatId));
      if (!format) return c.json(noFormat, 404);
      const names = await resolveNames(signalsOf(format));
      if (names.error) return c.json({ error: names.error }, 400);
      body = formatCsv(runs, format, names, part, decimal);
      name = format.name;
    }

    return c.body(streamOf(body).pipeThrough(new TextEncoderStream()), 200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${fileName(runs, name, part)}"`,
    });
  });
