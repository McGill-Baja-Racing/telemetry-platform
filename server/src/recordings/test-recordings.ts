import { randomUUID } from "node:crypto";
import { sql } from "../db/index.ts";
import { writeSeconds } from "./import.ts";

/** A sample, `ms` after the run starts. */
export type Logged = { ms: number; canId: number; value: number };

type TestRun = {
  name?: string;
  sha256?: string;
  startMs: number;
  durationMs: number;
  samples?: Logged[];
};

/** Stores a run as an import would, in this database or the one given, and gives its id. */
export async function addRecording(
  { name = "test.bin", sha256 = randomUUID(), startMs, durationMs, samples = [] }: TestRun,
  database = sql,
) {
  const [{ id }] = await database<{ id: number }[]>`
    insert into recordings ${database({
      name,
      sha256,
      started_at: new Date(startMs).toISOString(),
      ended_at: new Date(startMs + durationMs).toISOString(),
      gps_time: true,
      sample_count: samples.length,
    })}
    returning id
  `;
  if (samples.length === 0) return id;
  const rows = samples.map(({ ms, canId, value }) => ({
    time: new Date(startMs + ms).toISOString(),
    recording_id: id,
    can_id: canId,
    value,
  }));
  await database`insert into samples ${database(rows)}`;
  await database.begin((tx) => writeSeconds(tx, id));
  return id;
}

/** Deletes the recordings a test made, with their samples and seconds. */
export async function deleteRecordings(ids: number[]) {
  await sql`delete from sample_seconds where recording_id in ${sql(ids)}`;
  await sql`delete from samples where recording_id in ${sql(ids)}`;
  await sql`delete from recordings where id in ${sql(ids)}`;
}
