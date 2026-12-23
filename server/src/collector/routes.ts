import { Hono } from "hono";
import { waitingChanges } from "../cloud/exchange.ts";
import { waitingLogs } from "../cloud/outbox.ts";
import { upkeepAlert } from "../upkeep/alert.ts";
import { cardLogs, status } from "./collector.ts";

export const collectorRoutes = new Hono()
  .get("/", async (c) => {
    const toSend = (await waitingLogs()).size;
    const alert = await upkeepAlert();
    return c.json({ ...status, toSend, changesToSend: waitingChanges(), alert });
  })
  .get("/logs", async (c) => c.json(await cardLogs()));
