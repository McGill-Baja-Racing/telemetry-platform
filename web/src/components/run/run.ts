import { formatClock, formatValue, momentFormat } from "../../format.ts";
import { MAX_SPAN_SECONDS } from "../chart/gaps.ts";

/** Seconds from the start of the run, and metres driven. */
export type Lap = { start: number; end: number; distance: number };

/**
 * Values in physical units, aligned with `time` in seconds from the start of the run. `bucket` is
 * the seconds each lowest and highest value covers, null for the samples as recorded.
 */
export type Samples = {
  time: number[];
  values: Record<string, (number | null)[]>;
  bucket?: number | null;
};

/** The moments when a signal is above or below a value. */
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

type Fixes = { lat: number[]; lon: number[] };

/** Where a track lies, in degrees: `shrink` turns longitude into degrees of latitude. */
export function trackExtent({ lat, lon }: Fixes) {
  // Not Math.min(...lat): a long run has more fixes than a call takes arguments.
  const min = (list: number[]) => list.reduce((a, b) => Math.min(a, b));
  const max = (list: number[]) => list.reduce((a, b) => Math.max(a, b));
  const [south, north, west] = [min(lat), max(lat), min(lon)];
  const shrink = Math.cos((((south + north) / 2) * Math.PI) / 180);
  return { south, north, west, shrink, size: Math.max((max(lon) - west) * shrink, north - south) };
}

const METRES_PER_DEGREE = 111_195;
/** A parked car's fixes wander by metres, and the team's shortest real run spans 34 m. */
const MIN_TRACK_METRES = 20;

/** Whether the car drove, and so has a track to show. */
export function hasDriven(track: Fixes) {
  return track.lat.length > 1 && trackExtent(track).size * METRES_PER_DEGREE > MIN_TRACK_METRES;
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
  const ms = 0.001;
  const index = laps.findIndex((lap) => lap.start - ms <= from && to <= lap.end + ms);
  const lap = laps[index];
  return lap ? { index, lap, whole: from - lap.start < ms && lap.end - to < ms } : undefined;
}

/** A part of a run as people name it: "Lap 6" when it is one, else "29:40 to 33:03". */
export function partLabel(laps: Lap[], range: [number, number]) {
  const lap = lapOf(laps, range);
  if (lap?.whole) return `Lap ${lap.index + 1}`;
  return `${formatClock(range[0], false)} to ${formatClock(range[1], false)}`;
}

export function bestLap(laps: Lap[]) {
  return laps.reduce<Lap | undefined>(
    (best, lap) => (!best || lap.end - lap.start < best.end - best.start ? lap : best),
    undefined,
  );
}

/** A run as the API lists it. Without GPS time, it is dated from when the master powered on. */
type Recording = { startedAt: string; endedAt: string; gpsTime: boolean };

/** Seconds. */
export function durationOf(run: { startedAt: string; endedAt: string }) {
  return (Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 1000;
}

export function formatStarted(run: Recording) {
  return run.gpsTime ? momentFormat.format(Date.parse(run.startedAt)) : "No GPS time";
}

/** A run in a list to pick from, such as "log_0584.bin, Nov 8, 2026, 2:31 PM". */
export function runLabel(run: Recording & { name: string }) {
  return `${run.name}, ${formatStarted(run)}`;
}

/** What the run page and the runs preview say about a run: `distance` in metres, from its track. */
export function runFacts(run: Recording, distance: number | undefined, laps: Lap[]) {
  const facts: { label: string; value: string; unit?: string }[] = [
    { label: "Started", value: formatStarted(run) },
    { label: "Duration", value: formatClock(durationOf(run), false) },
  ];
  if (distance)
    facts.push({ label: "Distance", value: formatValue(distance / 1000, 1), unit: "km" });
  const best = bestLap(laps);
  if (best) {
    facts.push({
      label: "Laps",
      value: `${laps.length}, best ${formatClock(best.end - best.start)}`,
    });
  }
  return facts;
}
