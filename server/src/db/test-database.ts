import postgres from "postgres";
import type { TestProject } from "vitest/node";
import { applyMigrations } from "./migrate.ts";

export default (project: TestProject) => prepare(project.config.env.DATABASE_URL ?? "");

/** Creates the test database if needed and migrates it. Refuses any other database. */
export async function prepare(href: string) {
  const url = new URL(href);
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

  // TimescaleDB compresses in the background, which locks what a test deletes at the same time.
  const database = postgres(url.href);
  await database`
    select alter_job(job_id, scheduled => false) from timescaledb_information.jobs
    where proc_name = 'policy_compression'`;
  await database.end();
}
