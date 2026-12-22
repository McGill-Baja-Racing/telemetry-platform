import postgres from "postgres";
import type { TestProject } from "vitest/node";
import { applyMigrations } from "./migrate.ts";

/** Creates the test database if needed and migrates it. Refuses any other database. */
export default async function setup(project: TestProject) {
  const url = new URL(project.config.env.DATABASE_URL ?? "");
  const name = url.pathname.slice(1);
  if (!name.endsWith("_test"))
    throw new Error(`Tests only run on a *_test database, not "${name}"`);

  const admin = new URL(url);
  admin.pathname = "/postgres";
  const server = postgres(admin.href);
  const [exists] = await server`select 1 from pg_database where datname = ${name}`;
  if (!exists) await server`create database ${server(name)}`;
  await server.end();

  await applyMigrations(url.href);
}
