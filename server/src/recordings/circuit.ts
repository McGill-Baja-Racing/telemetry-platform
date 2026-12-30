import { eq, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { trackLines } from "../db/schema.ts";
import { quantile } from "../math.ts";
import {
  DRIVING_SPEED,
  findLaps,
  gateAt,
  metresFrom,
  type Point,
  planeAt,
  type Track,
} from "./track.ts";

const SEARCH_PLACES = 24;
/** From the way out to the way back, on average: a strip driven up and down is no circuit. */
const MIN_WIDTH_METRES = 10;
const SAME_PLACE_METRES = 15;
const MIN_SHARE = 0.75;
/** The time to find the straight of a path grows with the cube of its places. */
const PATH_PLACES = 400;
const STRAIGHT_WITHIN_METRES = 2;

type Place = Point & { speed: number };

const median = (values: number[]) => quantile(values, 0.5) ?? 0;

function isRound(length: number) {
  return (lap: { distance: number }) => Math.abs(lap.distance - length) < length / 10;
}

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

function widthOf(path: Place[], length: number) {
  const points = pointsOf(path);
  const area = points.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = points[(i + 1) % points.length];
    return sum + (x * nextY - nextX * y) / 2;
  }, 0);
  return (2 * Math.abs(area)) / length;
}

function circuitAt(track: Track, point: Point) {
  const crossings = gateAt(track, point)?.crossings ?? [];
  const laps = crossings.slice(1).map((end, i) => {
    const { distance: from } = crossings[i];
    return { from, distance: end.distance - from };
  });
  const fewestLaps = Math.max(2, laps.length * MIN_SHARE);
  const length = median(laps.map((lap) => lap.distance));
  const round = laps.filter(isRound(length));
  if (round.length < fewestLaps) return null;

  const paths = round.map((lap) => pathOf(track, lap.from, lap.distance));
  const path = paths[0].map((_, i): Place => {
    const middle = (key: keyof Place) => median(paths.map((places) => places[i][key]));
    return { lat: middle("lat"), lon: middle("lon"), speed: middle("speed") };
  });
  const same = paths.filter((places) =>
    places.every((place, i) => metresFrom(path[i])(place) < SAME_PLACE_METRES),
  );
  if (same.length < fewestLaps || widthOf(path, length) < MIN_WIDTH_METRES) return null;
  return { path, driven: same.length * length };
}

function straightOf(path: Place[]): Point {
  const points = pointsOf(path);
  let best = { score: 0, middle: path[0] };
  for (let from = 0; from < path.length; from++) {
    let speedSum = path[from].speed;
    for (let steps = 1; steps < path.length; steps++) {
      const covered = Array.from({ length: steps }, (_, i) => (from + i + 1) % path.length);
      const [x, y] = points[from];
      const end = covered[steps - 1];
      const [dx, dy] = [points[end][0] - x, points[end][1] - y];
      const length = Math.hypot(dx, dy);
      const metresOff = (i: number) =>
        Math.abs((points[i][0] - x) * dy - (points[i][1] - y) * dx) / length;
      if (covered.some((i) => metresOff(i) > STRAIGHT_WITHIN_METRES)) break;
      speedSum += path[end].speed;
      const score = (length * speedSum) / (steps + 1);
      if (score > best.score) best = { score, middle: path[(from + (steps >> 1)) % path.length] };
    }
  }
  return { lat: best.middle.lat, lon: best.middle.lon };
}

export function findStartLine(track: Track): Point | null {
  const driving = track.speed.flatMap((speed, fix) => (speed >= DRIVING_SPEED ? [fix] : []));
  if (driving.length === 0) return null;
  const metres = track.distance.at(-1) ?? 0;
  let best: ReturnType<typeof circuitAt> = null;
  for (let i = 0; i < SEARCH_PLACES; i++) {
    const fix = driving[Math.floor((driving.length * (i + 0.5)) / SEARCH_PLACES)];
    const circuit = circuitAt(track, { lat: track.lat[fix], lon: track.lon[fix] });
    if (circuit && circuit.driven > (best?.driven ?? 0)) best = circuit;
    if (best && best.driven > metres / 2) break;
  }
  const line = best && straightOf(best.path);
  return line && circuitAt(track, line) ? line : null;
}

async function savedLine(reader: Pick<typeof db, "select">, track: Track) {
  const saved = await reader
    .select()
    .from(trackLines)
    .where(eq(trackLines.found, true))
    .orderBy(trackLines.createdAt, trackLines.id);
  return saved.map(({ lines: [line] }) => line).find((line) => circuitAt(track, line));
}

async function startLineOf(track: Track) {
  const saved = await savedLine(db, track);
  if (saved) return saved;
  const own = findStartLine(track);
  if (!own) return null;
  return db.transaction(async (tx) => {
    // Two runs compared are opened at once: the second one waits for the line of the first.
    await tx.execute(sql`lock table ${trackLines} in share row exclusive mode`);
    const first = await savedLine(tx, track);
    if (!first) await tx.insert(trackLines).values({ lines: [own], found: true });
    return first ?? own;
  });
}

async function findCircuitLaps(track: Track) {
  const line = await startLineOf(track);
  if (!line) return { lines: [], gate: null, sectors: [], laps: [] };
  const found = findLaps(track, [line]);
  const length = median(found.laps.map((lap) => lap.distance));
  return { ...found, lines: [line], laps: found.laps.filter(isRound(length)) };
}

/** `lines` are those the team placed. Without one on the track, the start line is found. */
export async function findRunLaps(track: Track, lines: Point[]) {
  const asked = lines.length > 0 ? findLaps(track, lines) : null;
  return asked?.gate ? { ...asked, lines } : findCircuitLaps(track);
}
