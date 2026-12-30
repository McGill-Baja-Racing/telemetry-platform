import { randomUUID } from "node:crypto";
import { sql } from "../db/index.ts";
import { CAN_ID_LATITUDE, CAN_ID_LONGITUDE, CAN_ID_SPEED } from "../master/log-format.ts";
import { writeSeconds } from "./import.ts";

/** `ms` is from the start of the run. */
export type Logged = { ms: number; canId: number; value: number };

export const CENTRE = { lat: 45.5, lon: -73.6 };
export const RADIUS_M = 50;
const METRES_PER_DEGREE = 111_195;

export function onCircle(degrees: number) {
  const angle = (degrees * Math.PI) / 180;
  return {
    lat: CENTRE.lat + (RADIUS_M * Math.sin(angle)) / METRES_PER_DEGREE,
    lon:
      CENTRE.lon +
      (RADIUS_M * Math.cos(angle)) / (METRES_PER_DEGREE * Math.cos((CENTRE.lat * Math.PI) / 180)),
  };
}

export function fixAt(ms: number, degrees: number, speed = 20): Logged[] {
  const { lat, lon } = onCircle(degrees);
  return [
    { ms, canId: CAN_ID_SPEED, value: speed },
    { ms, canId: CAN_ID_LATITUDE, value: Math.round(lat * 1e7) },
    { ms, canId: CAN_ID_LONGITUDE, value: Math.round(lon * 1e7) },
  ];
}

type TestRun = {
  name?: string;
  sha256?: string;
  startMs: number;
  durationMs: number;
  samples?: Logged[];
};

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

export async function deleteRecordings(ids: number[]) {
  await sql`delete from sample_seconds where recording_id in ${sql(ids)}`;
  await sql`delete from samples where recording_id in ${sql(ids)}`;
  await sql`delete from recordings where id in ${sql(ids)}`;
}
