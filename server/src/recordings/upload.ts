import { stat } from "node:fs/promises";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { sql } from "../db/index.ts";
import { RECORD_BYTES } from "../master/log-format.ts";
import { placeMarks } from "../notes/marks.ts";
import { importRecording, storeSignals } from "./import.ts";
import { receive, received } from "./transit.ts";

/** The run's `sha256`, or as many random digits. */
export const transitKey = z.string().regex(/^[0-9a-f]{64}$/);

export const sentLog = {
  name: z.string().trim().min(1).max(255),
  from: z.coerce.number().int().min(0).default(0),
};

const uploadQuery = z.object({
  ...sentLog,
  key: transitKey,
  /** The size of the `.utc` companion sent before the `.bin`, or 0 without one. */
  utcBytes: z.coerce.number().int().min(0).default(0),
});

const signalsBody = z
  .array(
    z.object({
      canId: z.number().int().min(0).max(0x7ff),
      name: z.string().min(1),
      node: z.string(),
      units: z.string(),
    }),
  )
  .max(0x800);

export const uploadRoutes = new Hono()
  .get("/:key", zValidator("param", z.object({ key: transitKey })), async (c) =>
    c.json({ received: await received(c.req.valid("param").key) }),
  )
  /**
   * The body is the `.utc` companion then the `.bin`, as the collector stores them, so that a log
   * it collected is recognized. A 14 h log is about 220 MB, so it goes to a file and never sits in
   * memory.
   */
  .post("/", zValidator("query", uploadQuery), async (c) => {
    const { key, from, name, utcBytes } = c.req.valid("query");
    const path = await receive(key, from, c.req.raw.body ?? []);
    const { size } = await stat(path);
    if (size - utcBytes < RECORD_BYTES) return c.json({ error: `${name} has no readings` }, 400);
    // Signal names come from the master: an upload keeps the ones already stored.
    const run = await importRecording({ name, path, utcBytes, signals: new Map() });
    await placeMarks(name, run.id, path, utcBytes);
    return c.json(run, 200);
  })
  .put("/signals", zValidator("json", signalsBody), async (c) => {
    await storeSignals(sql, c.req.valid("json"));
    return c.body(null, 204);
  });
