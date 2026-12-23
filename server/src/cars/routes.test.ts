import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";

const api = testClient(app).api.cars;
const first = { number: "57", name: "2026 car", since: "2026-01-01" };
const next = { number: "", name: "2027 car", since: "2027-05-01" };

afterAll(async () => {
  await sql`delete from cars where name <> ${first.name}`;
  await sql.end();
});

test("lists the cars oldest first, starting with the one of every run so far", async () => {
  const saved = await parseResponse(api.$post({ json: next }));
  const older = await parseResponse(
    api.$post({ json: { number: "12", name: "2025 car", since: "2025-05-01" } }),
  );
  expect(await parseResponse(api.$get())).toMatchObject([older, first, saved]);

  const param = { id: String(saved.id) };
  expect((await api[":id"].$put({ param, json: { ...next, number: "31" } })).status).toBe(200);
  expect((await parseResponse(api.$get())).at(-1)).toEqual({ ...saved, number: "31" });

  expect((await api[":id"].$delete({ param })).status).toBe(204);
  expect((await api[":id"].$delete({ param })).status).toBe(404);
  expect((await api.$post({ json: { ...next, since: "2027-02-30" } })).status).toBe(400);
});
