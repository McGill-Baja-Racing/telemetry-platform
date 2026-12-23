import { and, eq, gte, lt, lte } from "drizzle-orm";
import { intersect } from "drizzle-orm/pg-core";
import { db } from "../db/index.ts";
import { sampleSeconds } from "../db/schema.ts";
import { DRIVING_SPEED } from "../teams/seconds.ts";
import {
  CAN_ID_LATITUDE,
  CAN_ID_LONGITUDE,
  findLaps,
  gateAt,
  METRES_PER_DEGREE,
  type Point,
  planeAt,
  readTrack,
  type Track,
} from "./track.ts";
import { divisorOf } from "./units.ts";

/** Where a circuit is looked for: places of the drive, spread evenly. */
const SEARCH_PLACES = 24;
/** From the way out to the way back, on average: a strip driven up and down is no circuit. */
const MIN_WIDTH_METRES = 10;
/** How far apart two laps pass the same place at most. */
const SAME_PLACE_METRES = 15;
/** The share of a run's laps that go round its circuit: under it, the car was driving about. */
const MIN_SHARE = 0.75;
/** Of a circuit's path: the time to find its straight grows with their cube. */
const PATH_PLACES = 400;
const STRAIGHT_WITHIN_METRES = 2;

type Place = Point & { speed: number };

function median(values: number[]) {
  return values.toSorted((a, b) => a - b)[values.length >> 1];
}

/** Whether a lap is about as long as the circuit. */
function isRound(length: number) {
  return (lap: { distance: number }) => Math.abs(lap.distance - length) < length / 10;
}

/** Where the car was at even distances over a lap that starts at `from`, in metres. */
function pathOf(track: Track, from: number, distance: number): Place[] {
  let fix = track.distance.findIndex((driven) => driven > from);
  return Array.from({ length: PATH_PLACES }, (_, i) => {
    const at = from + (distance * i) / PATH_PLACES;
    while (track.distance[fix] <= at) fix++;
    const before = track.distance[fix - 1];
    const share = (at - before) / (track.distance[fix] - before);
    const between = (values: number[]) => values[fix - 1] + share * (values[fix] - values[fix - 1]);
    return { lat: between(track.lat), lon: between(track.lon), speed: between(track.speed) };
  });
}

function pointsOf(path: Place[]) {
  const { east, north } = planeAt(path[0]);
  return path.map(({ lat, lon }) => [east(lon), north(lat)]);
}

/** The mean width of a closed path in metres: twice its area over its length. */
function widthOf(path: Place[], length: number) {
  const points = pointsOf(path);
  const area = points.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = points[(i + 1) % points.length];
    return sum + (x * nextY - nextX * y) / 2;
  }, 0);
  return (2 * Math.abs(area)) / length;
}

/**
 * The circuit driven through `point`: the middle of its laps' paths, and the metres they add up to.
 * Null when the car did not come back there time after time by the same way.
 */
function circuitAt(track: Track, point: Point) {
  const crossings = gateAt(track, point)?.crossings ?? [];
  const laps = crossings.slice(1).map((end, i) => {
    const { distance: from } = crossings[i];
    return { from, distance: end.distance - from };
  });
  const enough = Math.max(2, laps.length * MIN_SHARE);
  const length = median(laps.map((lap) => lap.distance));
  const round = laps.filter(isRound(length));
  if (round.length < enough) return null;

  const paths = round.map((lap) => pathOf(track, lap.from, lap.distance));
  const path = paths[0].map((_, i): Place => {
    const middle = (key: keyof Place) => median(paths.map((places) => places[i][key]));
    return { lat: middle("lat"), lon: middle("lon"), speed: middle("speed") };
  });
  const same = paths.filter((places) =>
    places.every((place, i) => {
      const { east, north } = planeAt(path[i]);
      return Math.hypot(east(place.lon), north(place.lat)) < SAME_PLACE_METRES;
    }),
  );
  if (same.length < enough || widthOf(path, length) < MIN_WIDTH_METRES) return null;
  return { path, driven: same.length * length };
}

/** The middle of the straight of a circuit that is the longest and fastest. */
function straightOf(path: Place[]): Point {
  const points = pointsOf(path);
  let best = { score: 0, middle: path[0] };
  for (let from = 0; from < path.length; from++) {
    let speeds = path[from].speed;
    for (let steps = 1; steps < path.length; steps++) {
      const on = Array.from({ length: steps }, (_, i) => (from + i + 1) % path.length);
      const [x, y] = points[from];
      const end = on[steps - 1];
      const [dx, dy] = [points[end][0] - x, points[end][1] - y];
      const length = Math.hypot(dx, dy);
      const off = (i: number) => Math.abs((points[i][0] - x) * dy - (points[i][1] - y) * dx);
      if (on.some((i) => off(i) > STRAIGHT_WITHIN_METRES * length)) break;
      speeds += path[end].speed;
      const score = (length * speeds) / (steps + 1);
      if (score > best.score) best = { score, middle: path[(from + (steps >> 1)) % path.length] };
    }
  }
  return { lat: best.middle.lat, lon: best.middle.lon };
}

/** Where to start the laps of a run, or null when it is not made of laps. */
export function findStartLine(track: Track): Point | null {
  const driving = track.speed.flatMap((speed, fix) => (speed >= DRIVING_SPEED ? [fix] : []));
  if (driving.length === 0) return null;
  const metres = track.distance.at(-1) ?? 0;
  let best: ReturnType<typeof circuitAt> = null;
  for (let i = 0; i < SEARCH_PLACES; i++) {
    const fix = driving[Math.floor((driving.length * (i + 0.5)) / SEARCH_PLACES)];
    const circuit = circuitAt(track, { lat: track.lat[fix], lon: track.lon[fix] });
    if (circuit && circuit.driven > (best?.driven ?? 0)) best = circuit;
    // Most of the run already: no other circuit can be longer.
    if (best && best.driven > metres / 2) break;
  }
  const line = best && straightOf(best.path);
  return line && circuitAt(track, line) ? line : null;
}

/** The earlier runs that may have passed `point`, first one first. */
async function runsBefore(recordingId: number, { lat, lon }: Point) {
  const passing = (canId: number, degrees: number) => {
    const reach = SAME_PLACE_METRES / METRES_PER_DEGREE;
    return db
      .select({ id: sampleSeconds.recordingId })
      .from(sampleSeconds)
      .where(
        and(
          lt(sampleSeconds.recordingId, recordingId),
          eq(sampleSeconds.canId, canId),
          gte(sampleSeconds.max, (degrees - reach) * divisorOf(canId)),
          lte(sampleSeconds.min, (degrees + reach) * divisorOf(canId)),
        ),
      );
  };
  const runs = await intersect(passing(CAN_ID_LATITUDE, lat), passing(CAN_ID_LONGITUDE, lon));
  return runs.map((run) => run.id).sort((a, b) => a - b);
}

/** Kept until the server stops: a run's samples never change once imported. */
const startLines = new Map<number, Promise<Point | null>>();

/**
 * The start line found for a run, or null when it is not made of laps. The first run on a circuit
 * gives its line to the later ones, so that their laps compare.
 */
function startLineOf(recordingId: number, track?: Track) {
  const kept = startLines.get(recordingId);
  if (kept) return kept;
  const line = searchStartLine(recordingId, track);
  startLines.set(recordingId, line);
  line.catch(() => startLines.delete(recordingId));
  return line;
}

async function searchStartLine(recordingId: number, loaded?: Track): Promise<Point | null> {
  const track = loaded ?? (await readTrack(recordingId, 0));
  const own = findStartLine(track);
  if (!own) return null;
  for (const earlier of await runsBefore(recordingId, own)) {
    const line = await startLineOf(earlier);
    if (line && circuitAt(track, line)) return line;
  }
  return own;
}

/** The laps of a run from the start line found for it, less those that are not one round. */
export async function findCircuitLaps(recordingId: number, track: Track) {
  const line = await startLineOf(recordingId, track);
  if (!line) return { lines: [], gate: null, sectors: [], laps: [] };
  const found = findLaps(track, [line]);
  const length = median(found.laps.map((lap) => lap.distance));
  return { ...found, lines: [line], laps: found.laps.filter(isRound(length)) };
}
