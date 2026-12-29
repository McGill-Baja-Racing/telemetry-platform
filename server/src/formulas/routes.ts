import { asc, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/index.ts";
import { deleteRow, insertRow, updateRow } from "../db/rows.ts";
import { exportFormats, formulas } from "../db/schema.ts";
import { msRange, notFound, recordingTimes } from "../recordings/lookup.ts";
import { readSeries } from "../recordings/series.ts";
import { idParam, inOrder, span, urlId, validated } from "../requests.ts";
import { checkFormula, formulaKey } from "./calculate.ts";

const expression = z.string().trim().min(1).max(500);

const formulaBody = z
  .object({
    name: z.string().trim().min(1).max(60),
    expression,
    units: z.string().trim().max(20),
    team: z.string().trim().min(1).max(40),
  })
  .superRefine(async ({ expression }, context) => {
    const { error } = await checkFormula(expression);
    if (error) context.addIssue({ code: "custom", message: error });
  });

const formulaJson = validated("json", formulaBody);

const previewQuery = inOrder(
  z.object({
    run: urlId,
    expression,
    points: z.coerce.number().int().min(2).max(2000),
    ...span,
  }),
);

const noFormula = { error: "No such formula" };

const withKey = (row: typeof formulas.$inferSelect) => ({ ...row, key: formulaKey(row.id) });

export const formulaRoutes = new Hono()
  .get("/", async (c) => {
    const rows = await db.select().from(formulas).orderBy(asc(formulas.team), asc(formulas.name));
    return c.json(rows.map(withKey));
  })
  .post("/", formulaJson, async (c) => {
    const saved = await insertRow(formulas, c.req.valid("json"));
    return c.json(withKey(saved), 201);
  })
  .put("/:id", idParam, formulaJson, async (c) => {
    const saved = await updateRow(formulas, c.req.valid("param").id, c.req.valid("json"));
    return saved ? c.json(withKey(saved)) : c.json(noFormula, 404);
  })
  .delete("/:id", idParam, async (c) => {
    const key = formulaKey(c.req.valid("param").id);
    const [format] = await db
      .select({ name: exportFormats.name })
      .from(exportFormats)
      .where(
        sql`${exportFormats.columns} @> ${JSON.stringify([{ signal: key }])}::jsonb
          or ${exportFormats.rows}->>'signal' = ${key}`,
      );
    if (format) return c.json({ error: `The export format ${format.name} uses it` }, 409);
    const deleted = await deleteRow(formulas, c.req.valid("param").id);
    return deleted ? c.body(null, 204) : c.json(noFormula, 404);
  })
  .get("/preview", validated("query", previewQuery), async (c) => {
    const { run, expression, points, from, to } = c.req.valid("query");
    const times = await recordingTimes(run);
    if (!times) return c.json(notFound, 404);
    const checked = await checkFormula(expression);
    if (checked.error !== undefined) return c.json({ error: checked.error }, 400);
    const { time, values } = await readSeries({
      recordingId: run,
      startMs: times.startMs,
      plain: [],
      calculated: [{ key: "preview", node: checked.node }],
      canIds: checked.canIds,
      ...msRange(times, from, to),
      points,
    });
    return c.json({ time, values: values.preview });
  });
