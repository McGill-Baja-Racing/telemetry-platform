import { Hono } from "hono";
import { compress } from "hono/compress";
import { csrf } from "hono/csrf";
import { etag } from "hono/etag";
import { carRoutes } from "./cars/routes.ts";
import { savedWorkRoutes, sharedRunRoutes } from "./cloud/routes.ts";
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
import { trackRoutes } from "./tracks/routes.ts";
import { viewRoutes } from "./views/routes.ts";

/** Keep the calls chained: `AppType` carries the route types to the web app. */
export const app = new Hono()
  .basePath("/api")
  .use(compress())
  .get("/health", (c) => c.json({ ok: true }))
  .route("/session", sessionRoutes)
  .use(signedIn)
  .use("/live/*", csrf())
  .route("/exports", exportRoutes)
  .route("/live", liveRoutes)
  .route("/shared-runs", sharedRunRoutes)
  .route("/uploads", uploadRoutes)
  // Below, what the browser already has is not sent again. Above, it would hold back the streams.
  .use(etag())
  .route("/cars", carRoutes)
  .route("/collector", collectorRoutes)
  .route("/diagnostics", diagnosticsRoutes)
  .route("/formulas", formulaRoutes)
  .route("/notes", noteRoutes)
  .route("/recordings", recordingRoutes)
  .route("/recordings", statsRoutes)
  .route("/saved-work", savedWorkRoutes)
  .route("/teams", teamRoutes)
  .route("/tracks", trackRoutes)
  .route("/views", viewRoutes);

export type { LiveLaps } from "./live/laps.ts";
export type { LivePlace, TrackPart } from "./live/place.ts";
export type { LiveRow } from "./live/relay.ts";
export type AppType = typeof app;
