import { Hono } from "hono";
import { compress } from "hono/compress";
import { collectorRoutes } from "./collector/routes.ts";
import { exportRoutes } from "./exports/routes.ts";
import { formulaRoutes } from "./formulas/routes.ts";
import { diagnosticsRoutes } from "./health/routes.ts";
import { liveRoutes } from "./live/routes.ts";
import { noteRoutes } from "./notes/routes.ts";
import { recordingRoutes } from "./recordings/routes.ts";
import { statsRoutes } from "./recordings/stats.ts";
import { uploadRoutes } from "./recordings/upload.ts";
import { sessionRoutes, signedIn } from "./session/routes.ts";
import { teamRoutes } from "./teams/routes.ts";

/**
 * Keep the calls chained: `AppType` carries the route types to the frontend. Every route after
 * `signedIn` needs a session.
 */
export const app = new Hono()
  .basePath("/api")
  .use(compress())
  .get("/health", (c) => c.json({ ok: true }))
  .route("/session", sessionRoutes)
  .use(signedIn)
  .route("/collector", collectorRoutes)
  .route("/diagnostics", diagnosticsRoutes)
  .route("/exports", exportRoutes)
  .route("/formulas", formulaRoutes)
  .route("/live", liveRoutes)
  .route("/notes", noteRoutes)
  .route("/recordings", recordingRoutes)
  .route("/recordings", statsRoutes)
  .route("/teams", teamRoutes)
  .route("/uploads", uploadRoutes);

export type AppType = typeof app;
