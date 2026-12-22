import { createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { sql } from "../db/index.ts";
import { RECORD_BYTES } from "../master/log-format.ts";
import { importRecording, storeSignals } from "./import.ts";

const uploadQuery = z.object({
  /** The `.bin` file's name, which names the run. */
  name: z.string().trim().min(1).max(255),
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
  /**
   * A `.bin` log from the car's SD card, and its optional `.utc` companion, as one body: the
   * companion first, as the collector stores them, so that a log it collected is recognized. A 14 h
   * log is about 220 MB, so the body goes to a temporary file and never sits in memory.
   */
  .post("/", zValidator("query", uploadQuery), async (c) => {
    const { name, utcBytes } = c.req.valid("query");
    const body = c.req.raw.body;
    if (!body) return c.json({ error: "The request has no file" }, 400);

    const folder = await mkdtemp(join(tmpdir(), "baja-upload-"));
    try {
      const path = join(folder, "log");
      await pipeline(body, createWriteStream(path));
      const { size } = await stat(path);
      if (size - utcBytes < RECORD_BYTES) return c.json({ error: `${name} has no samples` }, 400);
      // Signal names come from the master: an upload keeps the ones already stored.
      const signals = new Map();
      return c.json(await importRecording({ name, path, utcBytes, signals }), 200);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  })
  /** The signals the laptop knows from the master, sent before its runs. */
  .put("/signals", zValidator("json", signalsBody), async (c) => {
    await storeSignals(sql, c.req.valid("json"));
    return c.body(null, 204);
  });
