import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

/** The largest id that a table's `integer` column holds. */
export const MAX_ID = 2_147_483_647;

export const id = z.number().int().positive().max(MAX_ID);
export const urlId = z.coerce.number().pipe(id);

export const idParam = zValidator(
  "param",
  z.object({ id: z.coerce.number().int().min(0).max(MAX_ID) }),
);

/** Checks a request's JSON body or query, or answers 400 with its first problem in words. */
export function validated<Target extends "json" | "query", T extends z.ZodType>(
  target: Target,
  schema: T,
) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) return c.json({ error: result.error.issues[0].message }, 400);
  });
}

const DAY_SECONDS = 86_400;
export const seconds = z
  .number()
  .min(0)
  .max(100 * DAY_SECONDS);
export const span = {
  from: z.coerce.number().pipe(seconds).default(0),
  to: z.coerce.number().pipe(seconds).optional(),
};

/** Makes a query that has `from` and `to` refuse a range that ends before it starts. */
export function inOrder<T extends z.ZodType<{ from: number; to?: number }>>(schema: T) {
  return schema.refine((query) => query.to === undefined || query.from < query.to, {
    message: "from must be before to",
  });
}

/** `?runs=20,21`, up to `most` runs. */
export function runIds(most: number) {
  return z
    .string()
    .transform((ids) => [...new Set(ids.split(",").map(Number))])
    .pipe(z.array(id).min(1).max(most));
}

/** The start line of a track, then its sector lines, each as the point someone picked. */
export const linePoints = z
  .array(z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }))
  .max(10);

/** The file name of a log, by the car's own rule. */
export const logName = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,40}\.bin$/, "Use 1 to 40 letters, digits, _ or -");
