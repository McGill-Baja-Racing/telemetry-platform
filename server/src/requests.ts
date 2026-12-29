import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

export const MAX_ID = 2_147_483_647;

export const id = z.number().int().positive().max(MAX_ID);
export const urlId = z.coerce.number().pipe(id);

export const idParam = zValidator(
  "param",
  z.object({ id: z.coerce.number().int().min(0).max(MAX_ID) }),
);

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

export function inOrder<T extends z.ZodType<{ from: number; to?: number }>>(schema: T) {
  return schema.refine((query) => query.to === undefined || query.from < query.to, {
    message: "from must be before to",
  });
}

export function runIds(most: number) {
  return z
    .string()
    .transform((ids) => [...new Set(ids.split(",").map(Number))])
    .pipe(z.array(id).min(1).max(most));
}

/** The start line first, then the sector lines, each as a point picked on it. */
export const linePoints = z
  .array(z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }))
  .max(10);

/** The car's own rule for a log's name. */
export const logName = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,40}\.bin$/, "Use 1 to 40 letters, digits, _ or -");
