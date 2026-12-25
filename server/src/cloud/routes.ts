import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { etag } from "hono/etag";
import { z } from "zod";
import { db } from "../db/index.ts";
import { recordings } from "../db/schema.ts";
import { importRebuilt, rebuiltLog } from "../recordings/rebuild.ts";
import { notFound, validated } from "../recordings/routes.ts";
import { receive } from "../recordings/transit.ts";
import { sentLog, transitKey } from "../recordings/upload.ts";
import { accept, readSavedWork } from "./exchange.ts";
import { readSharedRuns } from "./runs.ts";

const version = z.number().int().min(0);

const sentBody = z.array(
  z.object({
    kind: z.string(),
    uid: z.string().min(1).max(100),
    version,
    replaces: version,
    content: z.record(z.string(), z.any()).nullable(),
  }),
);

/** The online server's side of the exchange: the laptop reads all, then sends what is missing. */
export const savedWorkRoutes = new Hono()
  .get("/", etag(), async (c) => c.json(await readSavedWork()))
  .post("/", validated("json", sentBody), async (c) => c.json(await accept(c.req.valid("json"))));

const sentRun = z.object({ ...sentLog, importedAt: z.coerce.date() });
const runParam = zValidator("param", z.object({ sha256: transitKey }));

/** The online server's side of `exchangeRuns`, with each run as `rebuiltLog` makes it. */
export const sharedRunRoutes = new Hono()
  .get("/", etag(), async (c) => c.json(await readSharedRuns()))
  .get("/:sha256", runParam, validated("query", z.object({ from: sentLog.from })), async (c) => {
    const { sha256 } = c.req.valid("param");
    const [run] = await db.select().from(recordings).where(eq(recordings.sha256, sha256));
    if (!run) return c.json(notFound, 404);
    const log = createReadStream(await rebuiltLog(run), { start: c.req.valid("query").from });
    return c.body(Readable.toWeb(log) as ReadableStream, 200, {
      "content-type": "application/octet-stream",
    });
  })
  .put("/:sha256", runParam, validated("query", sentRun), async (c) => {
    const { sha256 } = c.req.valid("param");
    const { name, from, importedAt } = c.req.valid("query");
    const log = await receive(sha256, from, c.req.raw.body ?? []);
    return c.json(await importRebuilt(name, { sha256, importedAt }, new Map(), log));
  });
