import { sql } from "../db/index.ts";

/** Deletes the recordings a test made, with their samples and seconds. */
export async function deleteRecordings(ids: number[]) {
  await sql`delete from sample_seconds where recording_id in ${sql(ids)}`;
  await sql`delete from samples where recording_id in ${sql(ids)}`;
  await sql`delete from recordings where id in ${sql(ids)}`;
}
