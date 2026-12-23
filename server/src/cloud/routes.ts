import { Hono } from "hono";
import { etag } from "hono/etag";
import { z } from "zod";
import { validated } from "../recordings/routes.ts";
import { accept, readSavedWork } from "./exchange.ts";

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
