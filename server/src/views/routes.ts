import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/index.ts";
import { signalNames, teamViews } from "../db/schema.ts";
import { validated } from "../recordings/routes.ts";

const name = z.string().trim().min(1).max(60);

const nameBody = validated(
  "json",
  z.object({
    key: z.string().min(1).max(100),
    label: name.nullable(),
    chart: name.nullable(),
    digits: z.number().int().min(0).max(3).nullable(),
  }),
);

const teamBody = validated(
  "json",
  z.object({
    key: z.string().min(1).max(40),
    signals: z.array(z.string().min(1).max(100)).max(200),
    charts: z.record(
      z.string().max(100),
      z.object({
        y: z.tuple([z.number(), z.number()]).optional(),
        smoothing: z.number().min(0).max(60).optional(),
        frequency: z.boolean().optional(),
      }),
    ),
  }),
);

/** How people chose to show the car's signals, for everyone. */
export const viewRoutes = new Hono()
  .get("/", async (c) => {
    const [names, teams] = await Promise.all([
      db.select().from(signalNames),
      db.select().from(teamViews),
    ]);
    return c.json({ names, teams });
  })
  /** With nothing chosen, the signal or board is shown as the app does by itself. */
  .put("/names", nameBody, async (c) => {
    const { key, ...set } = c.req.valid("json");
    if (Object.values(set).every((value) => value === null)) {
      await db.delete(signalNames).where(eq(signalNames.key, key));
    } else {
      await db
        .insert(signalNames)
        .values({ key, ...set })
        .onConflictDoUpdate({ target: signalNames.key, set });
    }
    return c.body(null, 204);
  })
  .put("/teams", teamBody, async (c) => {
    const { key, ...set } = c.req.valid("json");
    await db
      .insert(teamViews)
      .values({ key, ...set })
      .onConflictDoUpdate({ target: teamViews.key, set });
    return c.body(null, 204);
  });
