import { randomUUID } from "node:crypto";
import { parseResponse } from "hono/client";
import { testClient } from "hono/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";
import { writeSeconds } from "./import.ts";
import { deleteRecordings } from "./test-recordings.ts";

const START_MS = Date.parse("2026-11-09T15:00:00.000Z");
const ENGINE_RPM = 187;
const GPS_SPEED = 1792;
const GPS_LATITUDE = 1793;
const GPS_LONGITUDE = 1794;

/** The GPS track is a 50 m circle around this point, driven anticlockwise once every 20 s. */
const CENTRE = { lat: 45.5, lon: -73.6 };
const RADIUS_M = 50;
const METRES_PER_DEGREE = 111_195;

function onCircle(degrees: number) {
  const angle = (degrees * Math.PI) / 180;
  return {
    lat: CENTRE.lat + (RADIUS_M * Math.sin(angle)) / METRES_PER_DEGREE,
    lon:
      CENTRE.lon +
      (RADIUS_M * Math.cos(angle)) / (METRES_PER_DEGREE * Math.cos((CENTRE.lat * Math.PI) / 180)),
  };
}

let recordingId: number;
/** The same circle, joined on its other side. */
let laterId: number;

type Logged = { ms: number; canId: number; value: number };

function fixAt(ms: number, degrees: number): Logged[] {
  const { lat, lon } = onCircle(degrees);
  return [
    { ms, canId: GPS_SPEED, value: 20 },
    { ms, canId: GPS_LATITUDE, value: Math.round(lat * 1e7) },
    { ms, canId: GPS_LONGITUDE, value: Math.round(lon * 1e7) },
  ];
}

async function record(samples: Logged[]) {
  const [{ id }] = await sql<{ id: number }[]>`
    insert into recordings ${sql({
      name: "test.bin",
      sha256: randomUUID(),
      started_at: new Date(START_MS).toISOString(),
      ended_at: new Date(START_MS + 100_000).toISOString(),
      gps_time: true,
      sample_count: samples.length,
    })}
    returning id
  `;
  await sql`
    insert into samples ${sql(
      samples.map(({ ms, canId, value }) => ({
        time: new Date(START_MS + ms).toISOString(),
        recording_id: id,
        can_id: canId,
        value,
      })),
    )}
  `;
  await sql.begin((tx) => writeSeconds(tx, id));
  return id;
}

/**
 * 100 s of engine RPM at 100 Hz, steady at 3000 except a spike then a dip 130 ms apart, and GPS
 * at 5 Hz that drops out between 60 and 80 s.
 */
beforeAll(async () => {
  const samples: Logged[] = [];
  for (let ms = 0; ms <= 100_000; ms += 10) {
    const value = ms === 42_370 ? 6000 : ms === 42_500 ? 1000 : 3000;
    samples.push({ ms, canId: ENGINE_RPM, value });
  }
  const later: Logged[] = [];
  for (let ms = 0; ms <= 100_000; ms += 200) {
    const degrees = (ms / 20_000) * 360;
    if (ms <= 60_000 || ms >= 80_000) samples.push(...fixAt(ms, degrees));
    later.push(...fixAt(ms, degrees + 180));
  }
  recordingId = await record(samples);
  laterId = await record(later);
});

afterAll(async () => {
  await deleteRecordings([recordingId, laterId]);
  await sql`delete from track_lines where found`;
  await sql.end();
});

const client = testClient(app);

function get(
  query: { signals: string; points: string; from?: string; to?: string },
  id = recordingId,
) {
  return client.api.recordings[":id"].samples.$get({ param: { id: String(id) }, query });
}

function series(query: Parameters<typeof get>[0]) {
  return parseResponse(get(query));
}

test("reduces a long range to the lowest and highest value of each bucket, in time order", async () => {
  const { time, values, bucket } = await series({ signals: "engine_rpm,gps_speed", points: "200" });

  expect(bucket).toBe(2);
  expect(time.length).toBeLessThanOrEqual(200);
  expect(time).toEqual(time.toSorted((a, b) => a - b));
  expect(time[0]).toBe(0);
  expect(values.engine_rpm).toHaveLength(time.length);
  expect(values.gps_speed).toHaveLength(time.length);

  const rpm = values.engine_rpm;
  expect(rpm).not.toContain(null);
  expect(rpm.indexOf(1000)).toBe(rpm.indexOf(6000) + 1);

  const gpsGap = time.filter((_, i) => values.gps_speed[i] === null);
  expect(gpsGap.length).toBeGreaterThan(0);
  expect(gpsGap.every((t) => t > 60 && t < 80)).toBe(true);
});

test("returns the raw samples of a short range, null where a signal has none", async () => {
  const short = await series({
    signals: "gps_speed,engine_rpm",
    from: "10",
    to: "10.05",
    points: "100",
  });

  expect(short).toEqual({
    time: [10, 10.01, 10.02, 10.03, 10.04, 10.05],
    values: {
      gps_speed: [20, null, null, null, null, null],
      engine_rpm: [3000, 3000, 3000, 3000, 3000, 3000],
    },
    bucket: null,
  });
});

test("rejects an unknown recording, an unknown signal and a reversed range", async () => {
  expect((await get({ signals: "engine_rpm", points: "100" }, 2 ** 31 - 1)).status).toBe(404);

  const unknown = await get({ signals: "engine_rpm,warp_drive", points: "100" });
  expect(unknown.status).toBe(400);
  expect(await unknown.json()).toEqual({ error: "Unknown signals: warp_drive" });

  const reversed = await get({ signals: "engine_rpm", points: "100", from: "20", to: "10" });
  expect(reversed.status).toBe(400);
});

test("lists the signals a recording has", async () => {
  const { name, signals } = await parseResponse(
    client.api.recordings[":id"].$get({ param: { id: String(recordingId) } }),
  );
  expect(name).toBe("test.bin");
  // The calculated ones come from the formulas of the other tests, which run at the same time.
  const recorded = signals.filter((signal) => !signal.name.startsWith("calc_"));
  expect(recorded.map((signal) => signal.name)).toEqual([
    "engine_rpm",
    "gps_speed",
    "gps_latitude",
    "gps_longitude",
  ]);
  expect(signals).toContainEqual({ name: "gps_latitude", node: "master_gps", units: "°" });
});

test("returns the GPS track in degrees with the distance driven", async () => {
  const { time, lat, lon, distance } = await parseResponse(
    client.api.recordings[":id"].track.$get({ param: { id: String(recordingId) } }),
  );
  expect(time).toHaveLength(402);
  expect([lat[0], lon[0]]).toEqual([
    expect.closeTo(onCircle(0).lat, 6),
    expect.closeTo(onCircle(0).lon, 6),
  ]);
  // 80 s of driving: the car is at the same place when the GPS drops out and when it comes back.
  expect(distance.at(-1)).toBeCloseTo(4 * 2 * Math.PI * RADIUS_M, -1);
});

function laps(lines: { lat: number; lon: number }[], id = recordingId) {
  return parseResponse(
    client.api.recordings[":id"].laps.$get({
      param: { id: String(id) },
      query: { lines: lines.map(({ lat, lon }) => `${lat},${lon}`).join(";") },
    }),
  );
}

test("counts laps from a start line on the track", async () => {
  const { gate, laps: found } = await laps([onCircle(90)]);
  expect(gate).toHaveLength(2);
  const distance = expect.closeTo(314, -1);
  expect(found.slice(0, 2)).toEqual([
    { start: expect.closeTo(5, 1), end: expect.closeTo(25, 1), distance, splits: [] },
    { start: expect.closeTo(25, 1), end: expect.closeTo(45, 1), distance, splits: [] },
  ]);
});

test("finds the start line when none is on the track, the same one for every run", async () => {
  // At once, as the compare page asks for them.
  const [{ lines, gate, laps: found }, later] = await Promise.all([laps([]), laps([], laterId)]);
  expect(gate).toHaveLength(2);
  expect(found.map(({ start, end }) => end - start)).toEqual(
    [20, 20, 40].map((s) => expect.closeTo(s, 1)),
  );
  expect((await laps([CENTRE])).lines).toEqual(lines);
  expect(later.lines).toEqual(lines);
  expect(later.laps).toHaveLength(4);

  // It is not one that the team placed, which would win over the others.
  const { tracks } = await parseResponse(client.api.tracks.$get());
  expect(tracks.map((track) => track.lines)).not.toContainEqual(lines);
});

test("splits laps at the sector lines, in the order the car meets them", async () => {
  const { sectors, laps: found } = await laps([onCircle(90), onCircle(0), CENTRE, onCircle(180)]);
  expect(sectors).toEqual([
    { line: 3, distance: expect.closeTo(78.5, -1), gate: expect.any(Array) },
    { line: 1, distance: expect.closeTo(235.6, -1), gate: expect.any(Array) },
  ]);
  expect(found[0].splits).toEqual([expect.closeTo(10, 1), expect.closeTo(20, 1)]);
});

test("gives the speed along the track, and the top one in the runs list", async () => {
  const track = await parseResponse(
    client.api.recordings[":id"].track.$get({ param: { id: String(recordingId) } }),
  );
  expect(track.speed).toHaveLength(track.time.length);
  expect(new Set(track.speed)).toEqual(new Set([20]));

  const runs = await parseResponse(client.api.recordings.$get());
  expect(runs.find((run) => run.id === recordingId)?.topSpeed).toBe(20);
});

test("renames a recording, with the names the logger accepts", async () => {
  const rename = (name: string, id = recordingId) =>
    client.api.recordings[":id"].$patch({ param: { id: String(id) }, json: { name } });

  const renamed = await rename("endurance_stint-2.bin");
  expect(await renamed.json()).toMatchObject({ id: recordingId, name: "endurance_stint-2.bin" });

  for (const name of ["second stint.bin", "stint2", ".bin", `${"a".repeat(41)}.bin`]) {
    expect((await rename(name)).status).toBe(400);
  }
  expect((await rename("stint.bin", 0)).status).toBe(404);

  const [{ name }] = await sql`select name from recordings where id = ${recordingId}`;
  expect(name).toBe("endurance_stint-2.bin");
  await rename("test.bin");
});
