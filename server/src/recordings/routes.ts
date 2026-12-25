import { desc, eq, inArray, max } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/index.ts";
import { recordings, sampleSeconds, samples, signals } from "../db/schema.ts";
import { calculatedFrom, resolveNames } from "../formulas/calculate.ts";
import { CAN_ID_SPEED } from "../master/log-format.ts";
import { id, idParam, inOrder, linePoints, logName, span, validated } from "../requests.ts";
import { readArchived, saveArchived } from "./archive.ts";
import { findCircuitLaps } from "./circuit.ts";
import { dated, msRange, notFound, withTimes } from "./lookup.ts";
import { readSeries } from "./series.ts";
import { findLaps, readTrack } from "./track.ts";
import { unitsOf } from "./units.ts";

const range = {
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

export const rangeQuery = inOrder(z.object(range));

const samplesQuery = inOrder(
  z.object({
    ...range,
    /** About the chart's width. */
    points: z.coerce.number().int().min(2).max(10_000),
  }),
);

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

const renameBody = z.object({ name: logName });

const archiveBody = z.object({
  runs: z.array(id).min(1).max(10_000),
  archived: z.boolean(),
});

const listed = {
  id: recordings.id,
  ...dated,
  sampleCount: recordings.sampleCount,
  driver: recordings.driver,
};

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
   * Renames the run here only. The collector knows the car's files by `master_logs` and their
   * content by `sha256`, so a renamed run is not collected again.
   */
  .patch("/:id", idParam, validated("json", renameBody), async (c) => {
    const [recording] = await db
      .update(recordings)
      .set(c.req.valid("json"))
      .where(eq(recordings.id, c.req.valid("param").id))
      .returning(listed);
    return recording ? c.json(recording) : c.json(notFound, 404);
  })
  .get("/:id/samples", idParam, withTimes, validated("query", samplesQuery), async (c) => {
    const { id } = c.req.valid("param");
    const { signals: named, from, to, points } = c.req.valid("query");
    const { startMs } = c.var.times;
    const range = msRange(c.var.times, from, to);
    return c.json(await readSeries({ recordingId: id, startMs, ...named, ...range, points }));
  })
  .get("/:id/track", idParam, withTimes, async (c) => {
    const track = await readTrack(c.req.valid("param").id, c.var.times.startMs);
    const distance = track.distance.map((metres) => Math.round(metres * 100) / 100);
    return c.json({ ...track, distance });
  })
  .get("/:id/laps", idParam, withTimes, validated("query", lapsQuery), async (c) => {
    const { id } = c.req.valid("param");
    const { lines } = c.req.valid("query");
    const track = await readTrack(id, c.var.times.startMs);
    const asked = lines.length > 0 ? findLaps(track, lines) : null;
    return c.json(asked?.gate ? { ...asked, lines } : await findCircuitLaps(track));
  });
