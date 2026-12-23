import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";

const api = testClient(app).api.views;
const read = () => parseResponse(api.$get());

afterAll(async () => {
  await sql`delete from signal_names`;
  await sql`delete from team_views`;
  await sql.end();
});

test("keeps the last name of a signal, until nothing is chosen for it", async () => {
  const key = "hub_temp_fl";
  const chosen = { key, label: "Front left hub", chart: "Hub temperature", digits: 1 };
  await api.names.$put({ json: { ...chosen, label: "Hub" } });
  await api.names.$put({ json: chosen });
  expect((await read()).names).toMatchObject([chosen]);

  await api.names.$put({ json: { key, label: null, chart: null, digits: null } });
  expect((await read()).names).toEqual([]);
  expect((await api.names.$put({ json: { ...chosen, digits: 9 } })).status).toBe(400);
});

test("keeps the last view that a team shared", async () => {
  const key = "Powertrain";
  await api.teams.$put({ json: { key, signals: ["engine_rpm"], charts: {} } });
  const last = {
    key,
    signals: ["engine_rpm", "calc_3"],
    charts: { "Engine speed": { y: [0, 4000] as [number, number], smoothing: 0.5 } },
  };
  await api.teams.$put({ json: last });
  expect((await read()).teams).toMatchObject([last]);
});
