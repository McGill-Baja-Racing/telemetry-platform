import { Hono } from "hono";
import { waitingLogs } from "../cloud/outbox.ts";
import { cardLogs, status } from "./collector.ts";

export const collectorRoutes = new Hono()
  .get("/", async (c) => c.json({ ...status, toSend: (await waitingLogs()).size }))
  .get("/logs", async (c) => c.json(await cardLogs()));
