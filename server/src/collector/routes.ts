import { Hono } from "hono";
import { waitingLogs } from "../cloud/outbox.ts";
import { upkeepAlert } from "../upkeep/alert.ts";
import { cardLogs, status } from "./collector.ts";

export const collectorRoutes = new Hono()
  .get("/", async (c) => {
    const toSend = (await waitingLogs()).size;
    return c.json({ ...status, toSend, alert: await upkeepAlert() });
  })
  .get("/logs", async (c) => c.json(await cardLogs()));
