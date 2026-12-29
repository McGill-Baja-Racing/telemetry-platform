import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/index.ts";
import { deleteRow, insertRow, updateRow } from "../db/rows.ts";
import { cars } from "../db/schema.ts";
import { idParam, validated } from "../requests.ts";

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
  .get("/", async (c) =>
    c.json(await db.select().from(cars).orderBy(cars.since, cars.number, cars.name)),
  )
  .post("/", carBody, async (c) => c.json(await insertRow(cars, c.req.valid("json")), 201))
  .put("/:id", idParam, carBody, async (c) => {
    const saved = await updateRow(cars, c.req.valid("param").id, c.req.valid("json"));
    return saved ? c.json(saved) : c.json(noCar, 404);
  })
  .delete("/:id", idParam, async (c) => {
    const deleted = await deleteRow(cars, c.req.valid("param").id);
    return deleted ? c.body(null, 204) : c.json(noCar, 404);
  });
