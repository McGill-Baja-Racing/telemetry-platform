import { stat } from "node:fs/promises";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { sql } from "../db/index.ts";
import { RECORD_BYTES } from "../master/log-format.ts";
import { importRecording, storeSignals } from "./import.ts";
import { receive, received } from "./transit.ts";

/** What a log is called while it is sent: the run's `sha256`, or as many random digits. */
export const transitKey = z.string().regex(/^[0-9a-f]{64}$/);

/** How a log is sent: its name, which names the run, and where the body starts in it. */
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
  /** After a cut, how many bytes of a log are here: the next `from`. */
  .get("/:key", zValidator("param", z.object({ key: transitKey })), async (c) =>
    c.json({ received: await received(c.req.valid("param").key) }),
  )
  /**
   * A `.bin` log from the car's SD card, and its optional `.utc` companion, as one body: the
   * companion first, as the collector stores them, so that a log it collected is recognized. A 14 h
   * log is about 220 MB, so the body goes to a temporary file and never sits in memory.
   */
  .post("/", zValidator("query", uploadQuery), async (c) => {
    const { key, from, name, utcBytes } = c.req.valid("query");
    const path = await receive(key, from, c.req.raw.body ?? []);
    const { size } = await stat(path);
    if (size - utcBytes < RECORD_BYTES) return c.json({ error: `${name} has no samples` }, 400);
    // Signal names come from the master: an upload keeps the ones already stored.
    return c.json(await importRecording({ name, path, utcBytes, signals: new Map() }), 200);
  })
  /** The signals the laptop knows from the master, sent before its runs. */
  .put("/signals", zValidator("json", signalsBody), async (c) => {
    await storeSignals(sql, c.req.valid("json"));
    return c.body(null, 204);
  });
