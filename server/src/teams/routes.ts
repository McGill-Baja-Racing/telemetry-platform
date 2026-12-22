import { eq, inArray, isNotNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/index.ts";
import { recordings } from "../db/schema.ts";
import { idParam, notFound, runIds, validated } from "../recordings/routes.ts";
import { brakesOf } from "./brakes.ts";
import { gearingOf } from "./powertrain.ts";
import { readTeamRuns, speedsOf } from "./runs.ts";
import { readSeconds } from "./seconds.ts";
import { readStarts } from "./starts.ts";
import { ACCELERATIONS, SHOCKS, suspensionOf } from "./suspension.ts";

/** The runs of a test day, or of any other set. */
const runsQuery = validated("query", z.object({ runs: runIds(100) }));

const driverJson = validated("json", z.object({ driver: z.string().trim().max(40) }));

export const teamRoutes = new Hono()
  .get("/runs", async (c) => c.json(await readTeamRuns()))
  .get("/suspension", runsQuery, async (c) => {
    const { runs } = c.req.valid("query");
    return c.json(suspensionOf(await readSeconds(runs, ["speed", ...SHOCKS, ...ACCELERATIONS])));
  })
  .get("/powertrain", runsQuery, async (c) => {
    const { runs } = c.req.valid("query");
    const [seconds, starts] = await Promise.all([
      readSeconds(runs, ["speed", "engine", "aim", "bearing"]),
      readStarts(runs),
    ]);
    return c.json({ starts, speeds: speedsOf(seconds), gearing: gearingOf(seconds) });
  })
  .get("/brakes", runsQuery, async (c) => {
    const { runs } = c.req.valid("query");
    return c.json(brakesOf(await readSeconds(runs, ["speed", "frontBrake", "rearBrake"])));
  })
  .get("/drivers", runsQuery, async (c) => {
    const { runs } = c.req.valid("query");
    const [seconds, drivers, names] = await Promise.all([
      readSeconds(runs, ["speed"]),
      db
        .select({ run: recordings.id, driver: recordings.driver })
        .from(recordings)
        .where(inArray(recordings.id, runs)),
      db
        .selectDistinct({ driver: recordings.driver })
        .from(recordings)
        .where(isNotNull(recordings.driver)),
    ]);
    const driverOf = new Map(drivers.map(({ run, driver }) => [run, driver]));
    return c.json({
      runs: speedsOf(seconds).map((run) => ({ ...run, driver: driverOf.get(run.run) ?? null })),
      /** Every name typed so far, so that a driver is spelled the same way each time. */
      names: names.flatMap(({ driver }) => driver ?? []).sort(),
    });
  })
  .patch("/drivers/:id", idParam, driverJson, async (c) => {
    const [saved] = await db
      .update(recordings)
      .set({ driver: c.req.valid("json").driver || null })
      .where(eq(recordings.id, c.req.valid("param").id))
      .returning({ run: recordings.id, driver: recordings.driver });
    return saved ? c.json(saved) : c.json(notFound, 404);
  });
