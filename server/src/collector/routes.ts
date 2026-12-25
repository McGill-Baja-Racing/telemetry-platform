import { Hono } from "hono";
import { waitingChanges } from "../cloud/exchange.ts";
import { waitingRuns } from "../cloud/runs.ts";
import { upkeepAlert } from "../upkeep/alert.ts";
import { cardLogs, status } from "./collector.ts";

export const collectorRoutes = new Hono()
  .get("/", async (c) => {
    const { toSend, toFetch } = await waitingRuns();
    const alert = await upkeepAlert();
    return c.json({ ...status, toSend, toFetch, changesToSend: waitingChanges(), alert });
  })
  .get("/logs", async (c) => c.json(await cardLogs()));
