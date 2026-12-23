import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/index.ts";
import { cars } from "../db/schema.ts";
import { idParam, validated } from "../recordings/routes.ts";

const carBody = validated(
  "json",
  z.object({
    number: z.string().trim().max(4),
    name: z.string().trim().min(1).max(40),
    since: z.iso.date(),
  }),
);

const noCar = { error: "No such car" };

export const carRoutes = new Hono()
  /** Oldest first, and the same on both servers when two start on the same day. */
  .get("/", async (c) =>
    c.json(await db.select().from(cars).orderBy(cars.since, cars.number, cars.name)),
  )
  .post("/", carBody, async (c) => {
    const [saved] = await db.insert(cars).values(c.req.valid("json")).returning();
    return c.json(saved, 201);
  })
  .put("/:id", idParam, carBody, async (c) => {
    const [saved] = await db
      .update(cars)
      .set(c.req.valid("json"))
      .where(eq(cars.id, c.req.valid("param").id))
      .returning();
    return saved ? c.json(saved) : c.json(noCar, 404);
  })
  /** Its runs go to the car before it. */
  .delete("/:id", idParam, async (c) => {
    const [deleted] = await db
      .delete(cars)
      .where(eq(cars.id, c.req.valid("param").id))
      .returning({ id: cars.id });
    return deleted ? c.body(null, 204) : c.json(noCar, 404);
  });
