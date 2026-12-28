import type { InferResponseType } from "hono/client";
import type { client } from "../../api.ts";
import {
  formatClock,
  formatLap,
  formatValue,
  momentFormat,
  testDay,
  timeFormat,
} from "../../format.ts";
import { MAX_SPAN_SECONDS } from "../chart/gaps.ts";
import { indexAt, MS, type Range, sameRange } from "../chart/view.ts";
import { logTitle } from "../live/logName.ts";

type RunApi = (typeof client.api.recordings)[":id"];

/**
 * In seconds from the start of the run, and metres. A split is null where the car left the track.
 */
export type Lap = InferResponseType<RunApi["laps"]["$get"], 200>["laps"][number] & {
  skipped?: boolean;
};

type ReadSamples = InferResponseType<RunApi["samples"]["$get"], 200>;

/**
 * `time` is in seconds from the start of the run; `bucket` in seconds, null for samples as
 * recorded.
 */
export type Samples = Pick<ReadSamples, "time" | "values"> & { bucket?: ReadSamples["bucket"] };

export type Highlight = { signal: string; above: boolean; value: number };

/**
 * When the highlighted signal is above or below its value, as the first and last seconds of each
 * stretch. Other signals' samples are skipped, and a silence like a GPS dropout ends a stretch.
 */
export function momentsOf({ time, values }: Samples, { signal, above, value }: Highlight) {
  const moments: [number, number][] = [];
  let last: [number, number] | undefined;
  (values[signal] ?? []).forEach((sample, i) => {
    if (sample === null) return;
    if (above ? sample <= value : sample >= value) {
      last = undefined;
    } else if (last && time[i] - last[1] <= MAX_SPAN_SECONDS) {
      last[1] = time[i];
    } else {
      last = [time[i], time[i]];
      moments.push(last);
    }
  });
  return moments;
}

export type Point = { lat: number; lon: number };
export type Fixes = { lat: number[]; lon: number[] };
/** In seconds from the start of the run, km/h and metres driven. */
export type Track = InferResponseType<RunApi["track"]["$get"], 200>;

/** `starts` says of each point whether a line starts there. */
export type Outline = Fixes & { starts: boolean[] };

/** Where a track lies, in degrees: `shrink` turns longitude into degrees of latitude. */
export function trackExtent({ lat, lon }: Fixes) {
  // Not Math.min(...lat): a long run has more fixes than a call takes arguments.
  const min = (list: number[]) => list.reduce((a, b) => Math.min(a, b));
  const max = (list: number[]) => list.reduce((a, b) => Math.max(a, b));
  const [south, north, west, east] = [min(lat), max(lat), min(lon), max(lon)];
  const shrink = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const size = Math.max((east - west) * shrink, north - south);
  return { south, north, west, east, shrink, size };
}

const METRES_PER_DEGREE = 111_195;
/** A parked car's fixes wander by metres, and the team's shortest real run spans 34 m. */
const MIN_TRACK_METRES = 20;

/** Whether the car drove, and so has a track to show. */
export function hasDriven(track: Fixes) {
  return track.lat.length > 1 && trackExtent(track).size * METRES_PER_DEGREE > MIN_TRACK_METRES;
}

/** As far from every fix as the API still takes a line for one of the track. */
const MAX_PICK_METRES = 30;

export function isOnTrack({ lat, lon }: Fixes, point: Point) {
  const shrink = Math.cos((point.lat * Math.PI) / 180);
  const reach = MAX_PICK_METRES / METRES_PER_DEGREE;
  return lat.some((at, i) => Math.hypot(at - point.lat, (lon[i] - point.lon) * shrink) < reach);
}

/**
 * The lines of the track that these fixes drove: the first whose start line they pass. `tracks` is
 * oldest first, so that a line added later does not take over.
 */
export function trackOf<T extends { lines: Point[] }>(tracks: T[], fixes: Fixes) {
  return tracks.find(({ lines }) => isOnTrack(fixes, lines[0]));
}

/** The index of the lap that `seconds` falls in, or -1. */
export function lapAt(laps: Lap[], seconds: number) {
  return laps.findIndex((lap) => lap.start <= seconds && seconds < lap.end);
}

/**
 * The lap a range of seconds lies in, and whether it is that whole lap. To the millisecond, as the
 * page's address keeps ranges.
 */
export function lapOf(laps: Lap[], [from, to]: [number, number]) {
  const index = laps.findIndex((lap) => lap.start - MS <= from && to <= lap.end + MS);
  const lap = laps[index];
  return lap ? { index, lap, whole: from - lap.start < MS && lap.end - to < MS } : undefined;
}

/** The number of the sector of `lap` that a range of seconds is, or 0. */
export function sectorOf(lap: Lap, range: Range) {
  return sectorsOf(lap).findIndex((sector) => sector && sameRange(sector, range)) + 1;
}

/** A part of a run as people name it: "Lap 6" when it is one, else "29:40 to 33:03". */
export function partLabel(laps: Lap[], range: [number, number]) {
  const lap = lapOf(laps, range);
  if (lap?.whole) return `Lap ${lap.index + 1}`;
  return `${formatClock(range[0], false)} to ${formatClock(range[1], false)}`;
}

type Times = Pick<Lap, "start" | "end">;

/** How many seconds more a lap took than the lap `other`, between the times as shown. */
export function lapGap(lap: Times, other: Times) {
  const [time, least] = [lap, other].map(({ start, end }) =>
    Math.floor(Math.round((end - start) * 1000) / 100),
  );
  return (time - least) / 10;
}

/** The fastest lap that is not skipped, or undefined when there is none. */
export function bestLap(laps: Lap[]) {
  return laps
    .filter((lap) => !lap.skipped)
    .reduce<Lap | undefined>(
      (best, lap) => (!best || lap.end - lap.start < best.end - best.start ? lap : best),
      undefined,
    );
}

/** Each sector of a lap as a range of the run, null where it missed a line; none without lines. */
export function sectorsOf({ start, end, splits }: Lap) {
  if (splits.length === 0) return [];
  const edges = [start, ...splits, end];
  return edges.slice(1).map((to, i): [number, number] | null => {
    const from = edges[i];
    return from === null || to === null ? null : [from, to];
  });
}

/** The seconds a lap spent in each sector. */
export function sectorTimes(lap: Lap) {
  return sectorsOf(lap).map((sector) => sector && sector[1] - sector[0]);
}

/**
 * The seconds each sector took more than in the lap `other`, between the times as shown, in tenths;
 * null without two times to compare.
 */
export function sectorGaps(lap: Lap, other: Lap) {
  const others = sectorTimes(other);
  return sectorTimes(lap).map((time, sector) => {
    const least = others[sector];
    return time && least ? (Math.round(time * 10) - Math.round(least * 10)) / 10 : null;
  });
}

/** The lowest time of each sector over the laps. */
export function bestSectors(laps: Lap[]) {
  const times = laps.filter((lap) => !lap.skipped).map(sectorTimes);
  return laps
    .slice(0, 1)
    .flatMap(sectorsOf)
    .map((_, sector) => Math.min(...times.map((lap) => lap[sector] ?? Number.POSITIVE_INFINITY)));
}

/** Where to put the lines that cut a lap into `count` sectors of the same length. */
export function equalSectors(track: Track, lap: Lap, count: number): Point[] {
  const from = track.distance[indexAt(track.time, lap.start)];
  return Array.from({ length: count - 1 }, (_, i) => {
    const fix = indexAt(track.distance, from + (lap.distance * (i + 1)) / count);
    return { lat: track.lat[fix], lon: track.lon[fix] };
  });
}

/** Below this, in km/h, the car is stopped: a parked car's GPS speed is not quite zero. */
const STOPPED_SPEED = 3;

/** The seconds the car spent stopped in a lap. */
export function stoppedTime({ time, speed }: Track, { start, end }: Lap) {
  let stopped = 0;
  for (let i = indexAt(time, start) + 1; time[i] < end; i++) {
    if (speed[i] < STOPPED_SPEED) stopped += time[i] - time[i - 1];
  }
  return stopped;
}

/** In km/h: GPS gives a parked car a speed too, and the slowest real run, a pull, reaches 6. */
export const PARKED_SPEED = 5;

/** When the car first moved, in seconds from the start of the run; 0 for one that never did. */
export function movedAt({ time, speed }: Track) {
  return time[speed.findIndex((value) => value >= PARKED_SPEED)] ?? 0;
}

/** Slow and fast for this run, in km/h: 5 % of its moving fixes are under one and over the other. */
export function speedScale({ speed }: Track): [number, number] {
  const moving = speed.filter((value) => value >= STOPPED_SPEED).sort((a, b) => a - b);
  if (moving.length === 0) return [0, 1];
  return [moving[Math.floor(moving.length * 0.05)], moving[Math.floor(moving.length * 0.95)]];
}

const CELL_METRES = 5;

/**
 * The mean speed at the place of each fix from `from` to `to`, over every time the car drove there
 * in between: laps lie on top of each other on the map, and the last one must not hide the others.
 */
export function speedByPlace({ lat, lon, speed }: Track, from: number, to: number) {
  const cell = CELL_METRES / METRES_PER_DEGREE;
  const shrink = Math.cos((lat[from] * Math.PI) / 180);
  const sums = new Map<string, { sum: number; count: number }>();
  const places = Array.from({ length: to - from + 1 }, (_, i) => {
    const fix = from + i;
    const key = `${Math.round(lat[fix] / cell)},${Math.round((lon[fix] * shrink) / cell)}`;
    const place = sums.get(key) ?? { sum: 0, count: 0 };
    sums.set(key, place);
    if (speed[fix] >= STOPPED_SPEED) {
      place.sum += speed[fix];
      place.count += 1;
    }
    return place;
  });
  return places.map(({ sum, count }) => (count ? sum / count : 0));
}

/** A run as the API lists it. Without GPS time, it is dated from when the master powered on. */
type Recording = { startedAt: string; endedAt: string; gpsTime: boolean; driver?: string | null };

/** Seconds. */
export function durationOf(run: { startedAt: string; endedAt: string }) {
  return (Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 1000;
}

/** Whether the logger named the run, by number or by date, and nobody since. */
const isUnnamed = ({ name }: { name: string }) => /^log_[\d_-]+\.bin$/.test(name);

/** Whether a run is told by its start alone: an unnamed log's file name gives another hour. */
export const isToldByStart = (run: Recording & { name: string }) => isUnnamed(run) && run.gpsTime;

/** An unnamed run's name reads as a file name; one somebody typed keeps the style around it. */
export const nameStyle = (name: string) =>
  isUnnamed({ name }) ? "font-mono text-sm text-muted" : undefined;

/** The car records whenever it is switched on: a shorter run rarely holds anything. */
export const SHORT_SECONDS = 30;

/**
 * Whether nobody would miss a run: a short one in which the car did not move, `topSpeed` being in
 * km/h, that nobody named or gave a driver.
 */
export function isForgettable(run: Recording & { name: string; topSpeed: number | null }) {
  const moved = (run.topSpeed ?? 0) >= PARKED_SPEED;
  return durationOf(run) < SHORT_SECONDS && !moved && isUnnamed(run) && !run.driver;
}

/** When a run started, such as "Nov 8, 2026, 2:31 PM", or that it has no GPS time. */
export function formatStarted(run: Recording) {
  return run.gpsTime ? momentFormat.format(Date.parse(run.startedAt)) : "No GPS time";
}

/** The test day of a run, which heads it in a list. */
export function runDay(run: Pick<Recording, "startedAt" | "gpsTime">) {
  return run.gpsTime ? testDay(run.startedAt) : "No GPS time";
}

/** A run on its own, such as "log_0584, Nov 8, 2026, 2:31 PM". */
export function runLabel(run: Recording & { name: string }) {
  return `${logTitle(run.name)}, ${formatStarted(run)}`;
}

export const RUN_SEARCH = "Name, date or driver";

/** Runs to pick from in a UiSelect. */
export function runOptions(runs: (Recording & { id: number; name: string })[]) {
  return runs.map((run) => ({
    label: logTitle(run.name),
    value: String(run.id),
    group: runDay(run),
    aside: [run.driver, run.gpsTime && timeFormat.format(Date.parse(run.startedAt))]
      .filter(Boolean)
      .join(", "),
    text: isToldByStart(run) ? formatStarted(run) : runLabel(run),
  }));
}

type Fact = { label: string; value: string; unit?: string };

/** What a run's track says of it: `distance` in metres, and its laps with the best one. */
export function trackFacts(distance: number | undefined, laps: Lap[]) {
  const facts: Fact[] = [];
  if (distance)
    facts.push({ label: "Distance", value: formatValue(distance / 1000, 1), unit: "km" });
  const best = bestLap(laps);
  if (best) {
    facts.push({
      label: "Laps",
      value: `${laps.length}, best ${formatLap(best.end - best.start)}`,
    });
  }
  return facts;
}

/** What the run page says about a run: `distance` in metres, from its track. */
export function runFacts(run: Recording, distance: number | undefined, laps: Lap[]) {
  const facts: Fact[] = [
    { label: "Started", value: formatStarted(run) },
    { label: "Duration", value: formatClock(durationOf(run), false) },
  ];
  if (run.driver) facts.push({ label: "Driver", value: run.driver });
  return [...facts, ...trackFacts(distance, laps)];
}
