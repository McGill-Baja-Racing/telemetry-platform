import { sql } from "../db/index.ts";
import { CAN_ID_LATITUDE, CAN_ID_LONGITUDE, CAN_ID_SPEED } from "../master/log-format.ts";
import { divisorOf } from "./units.ts";

/** km/h. Slower than this, the car is pushed, parked or on stands. */
export const DRIVING_SPEED = 10;
/** km/h. A parked car's GPS speed is not quite zero. */
export const STOPPED_SPEED = 3;

const METRES_PER_DEGREE = 111_195;
const MAX_PICK_METRES = 30;
const GATE_HALF_WIDTH_METRES = 15;
const MIN_LAP_METRES = 50;

export type Track = {
  time: number[];
  lat: number[];
  lon: number[];
  /** km/h. */
  speed: number[];
  /** Metres since the first fix. */
  distance: number[];
};

/** Whole steps from one number to the next, `per` of them in 1: half the bytes once compressed. */
function stepsOf(values: number[], per: number) {
  let last = 0;
  const steps = values.map((value) => {
    const step = Math.round(value * per) - last;
    last += step;
    return step;
  });
  return { per, steps };
}

export const packTrack = ({ time, lat, lon, speed, distance }: Track) => ({
  time: stepsOf(time, 1000),
  lat: stepsOf(lat, 1e7),
  lon: stepsOf(lon, 1e7),
  speed: stepsOf(speed, 100),
  distance: stepsOf(distance, 100),
});

export type Point = { lat: number; lon: number };

type Lap = {
  start: number;
  end: number;
  distance: number;
  /** Empty without a sector line, null for a sector where the car missed one of its lines. */
  sectors: ([from: number, to: number] | null)[];
};

function sectorsBetween(start: number, splits: (number | null)[], end: number): Lap["sectors"] {
  if (splits.length === 0) return [];
  const edges = [start, ...splits, end];
  return edges.slice(1).map((to, i) => {
    const from = edges[i];
    return from === null || to === null ? null : [from, to];
  });
}

export async function readTrack(recordingId: number, startMs: number): Promise<Track> {
  const rows: number[][] = await sql`
    select round(date_part('epoch', time) * 1000), can_id, value from samples
    where recording_id = ${recordingId}
      and can_id in ${sql([CAN_ID_SPEED, CAN_ID_LATITUDE, CAN_ID_LONGITUDE])}
    order by time, can_id
  `.values();

  const track = emptyTrack();
  for (let i = 0; i + 2 < rows.length; i++) {
    const [ms, first, speed] = rows[i];
    const [, , latitude] = rows[i + 1];
    const [lastMs, last, longitude] = rows[i + 2];
    if (first !== CAN_ID_SPEED || last !== CAN_ID_LONGITUDE || lastMs !== ms) continue;
    addFix(track, {
      time: (ms - startMs) / 1000,
      lat: latitude / divisorOf(CAN_ID_LATITUDE),
      lon: longitude / divisorOf(CAN_ID_LONGITUDE),
      speed,
    });
  }
  return track;
}

export const emptyTrack = (): Track => ({ time: [], lat: [], lon: [], speed: [], distance: [] });

export function addFix(track: Track, fix: Point & { time: number; speed: number }) {
  const { lat, lon } = fix;
  // Without a fix, the master logs 0, 0.
  if (lat === 0 && lon === 0) return;
  const last = track.lat.length - 1;
  const step = last < 0 ? 0 : metresFrom(fix)({ lat: track.lat[last], lon: track.lon[last] });
  track.time.push(fix.time);
  track.lat.push(lat);
  track.lon.push(lon);
  track.speed.push(fix.speed);
  track.distance.push((track.distance[last] ?? 0) + step);
}

/** `east` and `north` give metres from `origin`. */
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

export function metresFrom(origin: Point) {
  const { east, north } = planeAt(origin);
  return ({ lat, lon }: Point) => Math.hypot(east(lon), north(lat));
}

type Crossing = { time: number; distance: number };

/**
 * Null when `line` is not on the track. A crossing counts only in the direction the car drove
 * there.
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
 * The start line, then the sector lines in the order the car meets them. `gate` is null when the
 * start line is not on the track, and a sector line that is not on a lap is left out.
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
    return {
      start: from.time,
      end: end.time,
      distance: end.distance - from.distance,
      sectors: sectorsBetween(from.time, splits, end.time),
    };
  });

  return {
    gate: gate?.points ?? null,
    sectors: sectors.map(({ line, distance, points }) => ({ line, distance, gate: points })),
    laps,
  };
}
