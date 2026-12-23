import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { samples } from "../db/schema.ts";
import { divisorOf } from "./units.ts";

/** Logged together: a fix is one of each, at the same time. */
export const CAN_ID_SPEED = 0x700;
export const CAN_ID_LATITUDE = 0x701;
export const CAN_ID_LONGITUDE = 0x702;

export const METRES_PER_DEGREE = 111_195;
/** A line picked further than this from every fix is not on the track. */
const MAX_PICK_METRES = 30;
const GATE_HALF_WIDTH_METRES = 15;
/** Ignores the car rolling back and forth over the line. */
const MIN_LAP_METRES = 50;

export type Track = {
  /** Seconds from the start of the recording, one per GPS fix. */
  time: number[];
  lat: number[];
  lon: number[];
  /** km/h. */
  speed: number[];
  /** Metres driven since the first fix. */
  distance: number[];
};

export type Point = { lat: number; lon: number };

type Lap = {
  start: number;
  end: number;
  distance: number;
  /** When the car crossed each sector line, or null where it left the track around one. */
  splits: (number | null)[];
};

/** Every fix, about 2 MB for a 14 h run at 1 Hz: thin it out if runs get longer. */
export async function readTrack(recordingId: number, startMs: number): Promise<Track> {
  const rows = await db
    .select({ time: samples.time, canId: samples.canId, value: samples.value })
    .from(samples)
    .where(
      and(
        eq(samples.recordingId, recordingId),
        inArray(samples.canId, [CAN_ID_SPEED, CAN_ID_LATITUDE, CAN_ID_LONGITUDE]),
      ),
    )
    .orderBy(samples.time, samples.canId);

  const track = emptyTrack();
  for (let i = 0; i + 2 < rows.length; i++) {
    const [speed, latitude, longitude] = rows.slice(i, i + 3);
    const ms = speed.time.getTime();
    if (speed.canId !== CAN_ID_SPEED || longitude.canId !== CAN_ID_LONGITUDE) continue;
    if (longitude.time.getTime() !== ms) continue;
    addFix(track, {
      time: (ms - startMs) / 1000,
      lat: latitude.value / divisorOf(CAN_ID_LATITUDE),
      lon: longitude.value / divisorOf(CAN_ID_LONGITUDE),
      speed: speed.value,
    });
  }
  return track;
}

export const emptyTrack = (): Track => ({ time: [], lat: [], lon: [], speed: [], distance: [] });

export function addFix(track: Track, fix: Point & { time: number; speed: number }) {
  const { lat, lon } = fix;
  // Without a fix, the master logs 0, 0.
  if (lat === 0 && lon === 0) return;
  const previous = track.lat.length - 1;
  const step =
    previous < 0
      ? 0
      : Math.hypot(
          (lat - track.lat[previous]) * METRES_PER_DEGREE,
          (lon - track.lon[previous]) * METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180),
        );
  track.time.push(fix.time);
  track.lat.push(lat);
  track.lon.push(lon);
  track.speed.push(fix.speed);
  track.distance.push((track.distance[previous] ?? 0) + step);
}

/** The ground around `origin` as a plane: metres east and north of it. */
export function planeAt(origin: Point) {
  const perLon = METRES_PER_DEGREE * Math.cos((origin.lat * Math.PI) / 180);
  return {
    east: (lon: number) => (lon - origin.lon) * perLon,
    north: (lat: number) => (lat - origin.lat) * METRES_PER_DEGREE,
    toPoint: (x: number, y: number): Point => ({
      lat: origin.lat + y / METRES_PER_DEGREE,
      lon: origin.lon + x / perLon,
    }),
  };
}

type Crossing = { time: number; distance: number };

/**
 * A gate across the track at the fix closest to `line`, and when the car crossed it in the
 * direction it drove there, or null when `line` is not on the track. `usable` limits the fixes the
 * gate can go on.
 */
export function gateAt(track: Track, line: Point, usable: (fix: number) => boolean = () => true) {
  const { east, north, toPoint } = planeAt(line);
  const x = track.lon.map(east);
  const y = track.lat.map(north);

  let fix = -1;
  let closestDistance = MAX_PICK_METRES;
  for (let i = 0; i < x.length; i++) {
    const distance = Math.hypot(x[i], y[i]);
    if (distance < closestDistance && usable(i)) {
      fix = i;
      closestDistance = distance;
    }
  }
  if (fix < 0) return null;
  const before = Math.max(fix - 1, 0);
  const after = Math.min(fix + 1, x.length - 1);
  const length = Math.hypot(x[after] - x[before], y[after] - y[before]);
  if (length === 0) return null;

  // The direction of travel at the gate, and the gate's centre.
  const dx = (x[after] - x[before]) / length;
  const dy = (y[after] - y[before]) / length;
  const cx = x[fix];
  const cy = y[fix];

  const crossings: Crossing[] = [];
  for (let i = 0; i + 1 < x.length; i++) {
    const from = (x[i] - cx) * dx + (y[i] - cy) * dy;
    const to = (x[i + 1] - cx) * dx + (y[i + 1] - cy) * dy;
    if (!(from < 0 && to >= 0)) continue;
    const f = -from / (to - from);
    const across =
      (x[i] + f * (x[i + 1] - x[i]) - cx) * -dy + (y[i] + f * (y[i + 1] - y[i]) - cy) * dx;
    if (Math.abs(across) > GATE_HALF_WIDTH_METRES) continue;
    const distance = track.distance[i] + f * (track.distance[i + 1] - track.distance[i]);
    const last = crossings.at(-1);
    if (last && distance - last.distance < MIN_LAP_METRES) continue;
    crossings.push({ time: track.time[i] + f * (track.time[i + 1] - track.time[i]), distance });
  }

  return {
    fix,
    crossings,
    points: [
      toPoint(cx + dy * GATE_HALF_WIDTH_METRES, cy - dx * GATE_HALF_WIDTH_METRES),
      toPoint(cx - dy * GATE_HALF_WIDTH_METRES, cy + dx * GATE_HALF_WIDTH_METRES),
    ],
  };
}

/**
 * Laps between crossings of the start line, the first of `lines`, split by the other ones: the
 * sector lines, listed in the order the car meets them. `gate` is null when the start line is not
 * on the track, and a sector line that is not on a lap is left out.
 */
export function findLaps(track: Track, [start, ...sectorLines]: Point[]) {
  const gate = gateAt(track, start);
  const crossings = gate?.crossings ?? [];
  const ends = crossings.slice(1);
  const lapAt = (time: number) =>
    ends.findIndex((end, i) => crossings[i].time <= time && time < end.time);

  const sectors = sectorLines
    .flatMap((point, i) => {
      const found = gateAt(track, point, (fix) => lapAt(track.time[fix]) >= 0);
      if (!found) return [];
      const lap = crossings[lapAt(track.time[found.fix])];
      // `line` is its place in the request, to know which one is moved.
      return [{ ...found, line: i + 1, distance: track.distance[found.fix] - lap.distance }];
    })
    .sort((a, b) => a.distance - b.distance);

  const laps = ends.map((end, i): Lap => {
    const from = crossings[i];
    const splits = sectors.map((sector) => {
      // A line can be crossed twice where the track comes back along itself: the right crossing is
      // the one about as far into the lap as the line is.
      const off = (crossing: Crossing) =>
        Math.abs(crossing.distance - from.distance - sector.distance);
      const [best] = sector.crossings
        .filter((crossing) => crossing.time > from.time && crossing.time < end.time)
        .sort((a, b) => off(a) - off(b));
      return best && off(best) < (end.distance - from.distance) / 4 ? best.time : null;
    });
    return { start: from.time, end: end.time, distance: end.distance - from.distance, splits };
  });

  return {
    gate: gate?.points ?? null,
    sectors: sectors.map(({ line, distance, points }) => ({ line, distance, gate: points })),
    laps,
  };
}
