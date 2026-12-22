import { Hono } from "hono";
import { waitingLogs } from "../cloud/outbox.ts";
import { status } from "./collector.ts";

export const collectorRoutes = new Hono().get("/", async (c) =>
  c.json({ ...status, toSend: (await waitingLogs()).size }),
);
