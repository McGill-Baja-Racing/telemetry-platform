import { zValidator } from "@hono/zod-validator";
import { desc, eq, inArray, max } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { db } from "../db/index.ts";
import { recordings, sampleSeconds, samples, signals } from "../db/schema.ts";
import { calculatedFrom, resolveNames } from "../formulas/calculate.ts";
import { readArchived, saveArchived } from "./archive.ts";
import { findCircuitLaps } from "./circuit.ts";
import { readSeries } from "./series.ts";
import { CAN_ID_SPEED, findLaps, readTrack } from "./track.ts";
import { unitsOf } from "./units.ts";

/** The largest id a table's `integer` column holds. */
export const MAX_ID = 2_147_483_647;

export const idParam = zValidator(
  "param",
  z.object({ id: z.coerce.number().int().min(0).max(MAX_ID) }),
);

/** Checks a request's JSON body or query, or answers 400 with its first problem in words. */
export function validated<Target extends "json" | "query", T extends z.ZodType>(
  target: Target,
  schema: T,
) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) return c.json({ error: result.error.issues[0].message }, 400);
  });
}

/** Seconds from the start of the recording, at most 100 days; the whole recording by default. */
const SECONDS_MOST = 8_640_000;
export const seconds = z.number().min(0).max(SECONDS_MOST);
export const span = {
  from: z.coerce.number().min(0).max(SECONDS_MOST).default(0),
  to: z.coerce.number().min(0).max(SECONDS_MOST).optional(),
};

const range = {
  /** Signal names, comma-separated, read as the car signals and calculated signals they name. */
  signals: z
    .string()
    .min(1)
    .transform(async (text, context) => {
      const named = await resolveNames([...new Set(text.split(","))]);
      if (named.error) context.addIssue({ code: "custom", message: named.error });
      return named;
    }),
  ...span,
};

/** Makes a query that has `from` and `to` refuse a range that ends before it starts. */
export function inOrder<T extends z.ZodType<{ from: number; to?: number }>>(schema: T) {
  return schema.refine((query) => query.to === undefined || query.from < query.to, {
    message: "from must be before to",
  });
}

export const rangeQuery = inOrder(z.object(range));

/** `?runs=20,21`, up to `most` runs. */
export function runIds(most: number) {
  return z
    .string()
    .transform((ids) => [...new Set(ids.split(",").map(Number))])
    .pipe(z.array(z.number().int().positive().max(MAX_ID)).min(1).max(most));
}

/** Arguments of `refine`: a part of a run, from `from` to `to`, only goes with that run alone. */
export const partOfOneRun = [
  (query: { runs: number[]; from: number; to?: number }) =>
    query.runs.length === 1 || (query.from === 0 && query.to === undefined),
  { message: "Only whole runs go together" },
] as const;

const samplesQuery = inOrder(
  z.object({
    ...range,
    /** The times wanted when the range has too many samples to send: about the chart's width. */
    points: z.coerce.number().int().min(2).max(10_000),
  }),
);

/** A point of the start line, then of each sector line. */
export const linePoints = z
  .array(z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }))
  .max(10);

/** `?lines=45.52,-73.42;45.53,-73.41`, or `?lines=` for a run without any. */
const lapsQuery = z.object({
  lines: z
    .string()
    .transform((text) =>
      text
        .split(";")
        .filter(Boolean)
        .map((point) => {
          const [lat, lon] = point.split(",").map(Number);
          return { lat, lon };
        }),
    )
    .pipe(linePoints),
});

/** The logger's own rule for a log's file name, so a run keeps a name the car could give it. */
const renameBody = z.object({ name: z.string().regex(/^[A-Za-z0-9_-]{1,40}\.bin$/) });

const archiveBody = z.object({
  runs: z.array(z.number().int().positive().max(MAX_ID)).min(1).max(10_000),
  archived: z.boolean(),
});

/** The columns that name and date a run: `importedAt` is the only date of one without GPS time. */
export const dated = {
  name: recordings.name,
  startedAt: recordings.startedAt,
  endedAt: recordings.endedAt,
  gpsTime: recordings.gpsTime,
  importedAt: recordings.importedAt,
};

const listed = {
  id: recordings.id,
  ...dated,
  sampleCount: recordings.sampleCount,
  driver: recordings.driver,
};

type Times = { startMs: number; endMs: number };

/** When a recording starts and ends, or undefined if there is none with this `id`. */
export async function recordingTimes(id: number): Promise<Times | undefined> {
  const [times] = await db
    .select({ startedAt: recordings.startedAt, endedAt: recordings.endedAt })
    .from(recordings)
    .where(eq(recordings.id, id));
  return times && { startMs: times.startedAt.getTime(), endMs: times.endedAt.getTime() };
}

/** After `idParam`: a 404 for a recording that does not exist, else its times in `c.var.times`. */
export const withTimes = createMiddleware<{ Variables: { times: Times } }>(async (c, next) => {
  const times = await recordingTimes(Number(c.req.param("id")));
  if (!times) return c.json(notFound, 404);
  c.set("times", times);
  await next();
});

/** A range in seconds from the start of the recording, in milliseconds since 1970. */
export function msRange(times: Times, from: number, to: number | undefined) {
  return {
    fromMs: Math.floor(times.startMs + from * 1000),
    toMs: to === undefined ? times.endMs : Math.ceil(times.startMs + to * 1000),
  };
}

/** The CAN ID of each signal name, or an error naming the unknown ones. */
export async function canIdsOf(names: string[]) {
  const rows = await db
    .select({ canId: signals.canId, name: signals.name })
    .from(signals)
    .where(inArray(signals.name, names));
  const canIds = new Map(rows.map((row) => [row.name, row.canId]));
  const unknown = names.filter((name) => !canIds.has(name));
  return { canIds, error: unknown.length > 0 ? `Unknown signals: ${unknown.join(", ")}` : null };
}

export const notFound = { error: "No such recording" };

export const recordingRoutes = new Hono()
  .get("/", async (c) => {
    const speeds = db
      .select({ id: sampleSeconds.recordingId, top: max(sampleSeconds.max).as("top") })
      .from(sampleSeconds)
      .where(eq(sampleSeconds.canId, CAN_ID_SPEED))
      .groupBy(sampleSeconds.recordingId)
      .as("speeds");
    const rows = await db
      .select({ ...listed, topSpeed: speeds.top })
      .from(recordings)
      .leftJoin(speeds, eq(speeds.id, recordings.id))
      .orderBy(desc(recordings.startedAt));
    const archived = await readArchived();
    return c.json(rows.map((row) => ({ ...row, archived: archived.has(row.id) })));
  })
  /** Takes runs out of the lists for everyone, or back in. */
  .put("/archived", validated("json", archiveBody), async (c) => {
    const { runs, archived } = c.req.valid("json");
    return (await saveArchived(runs, archived)) > 0 ? c.body(null, 204) : c.json(notFound, 404);
  })
  .get("/:id", idParam, async (c) => {
    const { id } = c.req.valid("param");
    const [recording] = await db.select(listed).from(recordings).where(eq(recordings.id, id));
    if (!recording) return c.json(notFound, 404);
    const recorded = db
      .selectDistinct({ canId: samples.canId })
      .from(samples)
      .where(eq(samples.recordingId, id));
    const rows = await db
      .select()
      .from(signals)
      .where(inArray(signals.canId, recorded))
      .orderBy(signals.canId);
    const names = new Set(rows.map((row) => row.name));
    return c.json({
      ...recording,
      archived: (await readArchived()).has(id),
      signals: [
        ...rows.map(({ canId, name, node, units }) => ({
          name,
          node,
          units: unitsOf(canId, units),
        })),
        ...(await calculatedFrom(names)),
      ],
    });
  })
  /**
   * Renames the run here only, not its file on the car. The collector knows the car's files by
   * `master_logs` and their content by `sha256`, so a renamed run is not collected again.
   */
  .patch(
    "/:id",
    idParam,
    zValidator("json", renameBody, (result, c) => {
      if (!result.success) return c.json({ error: "Use 1 to 40 letters, digits, _ or -." }, 400);
    }),
    async (c) => {
      const [recording] = await db
        .update(recordings)
        .set(c.req.valid("json"))
        .where(eq(recordings.id, c.req.valid("param").id))
        .returning(listed);
      return recording ? c.json(recording) : c.json(notFound, 404);
    },
  )
  .get("/:id/samples", idParam, withTimes, validated("query", samplesQuery), async (c) => {
    const { id } = c.req.valid("param");
    const { signals: named, from, to, points } = c.req.valid("query");
    const { canIds, plain, calculated } = named;
    const { times } = c.var;
    return c.json(
      await readSeries({
        recordingId: id,
        startMs: times.startMs,
        signals: new Map(plain.map((name) => [canIds.get(name) as number, name])),
        calculated,
        canIds,
        ...msRange(times, from, to),
        points,
      }),
    );
  })
  .get("/:id/track", idParam, withTimes, async (c) =>
    c.json(await readTrack(c.req.valid("param").id, c.var.times.startMs)),
  )
  /** From the start line asked for, or one found in the track when the car did not pass it. */
  .get("/:id/laps", idParam, withTimes, validated("query", lapsQuery), async (c) => {
    const { id } = c.req.valid("param");
    const { lines } = c.req.valid("query");
    const track = await readTrack(id, c.var.times.startMs);
    const asked = lines.length > 0 ? findLaps(track, lines) : null;
    return c.json(asked?.gate ? { ...asked, lines } : await findCircuitLaps(track));
  });
