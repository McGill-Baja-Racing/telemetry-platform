import type { LiveSample } from "../master/client.ts";
import { CAN_ID_LATITUDE, CAN_ID_LONGITUDE, CAN_ID_SPEED } from "../master/log-format.ts";
import { addFix, emptyTrack, gateAt, type Point } from "../recordings/track.ts";
import { physical } from "./car.ts";

/** The GPS can fall back to one fix a second: up to twice that, the car was followed all along. */
export const HOLE_SECONDS = 2;
/** With a hole in it, a lap this many times the best one may be several: a crossing was missed. */
const SEVERAL_LAPS = 1.5;
/** Before a first lap tells how long they are, a longer hole may hide one. */
export const SHORTEST_LAP_SECONDS = 30;
/** Finding the crossings takes 2 ms per track the team knows, after four hours. */
const SEARCH_MS = 1000;

/** Times in seconds, null when the car was out of range as it crossed the line. */
export type LiveLaps = {
  /** `atLeast` when some laps may have been driven out of range. */
  count: number;
  atLeast: boolean;
  last: number | null;
  best: number | null;
  current: number | null;
  line: Point[];
};

/** `time` in seconds on the car's clock, `speed` in km/h. */
export type Fix = Point & { time: number; speed: number };

/** The last fix in what the car just sent, or null without a whole one. */
export function fixIn(samples: LiveSample[]): Fix | null {
  const [speed, lat, lon] = [CAN_ID_SPEED, CAN_ID_LATITUDE, CAN_ID_LONGITUDE].map((canId) =>
    samples.find((sample) => sample.canId === canId),
  );
  // An older firmware sends 0, 0 without a fix.
  if (!speed || !lat?.value || !lon?.value) return null;
  // Read between the three samples of a fix, it is whole the next time.
  if ([lat, lon].some(({ timestampMs }) => timestampMs !== speed.timestampMs)) return null;
  return {
    time: speed.timestampMs / 1000,
    lat: physical(lat.canId, lat.value),
    lon: physical(lon.canId, lon.value),
    speed: physical(speed.canId, speed.value),
  };
}

/**
 * Times the laps of the recording in progress as the run will, once imported: from the same fixes
 * and the same start line. What the car did out of range is left out rather than guessed.
 */
export class LapTimer {
  readonly #tracks: () => { lines: Point[] }[];
  #log: string | null = null;
  #track = emptyTrack();
  #holes: [from: number, to: number][] = [];
  #readAt: number | null = null;
  #start: { line: Point[]; crossings: number[] } | null = null;
  #searchedMs = 0;

  constructor(tracks: () => { lines: Point[] }[]) {
    this.#tracks = tracks;
  }

  /** Adds what was read at `carMs`. Another log starts over: `seenStart` is whether it just did. */
  take(log: string | null, seenStart: boolean, carMs: number, fix: Fix | null) {
    if (log !== this.#log) {
      this.#log = log;
      this.#track = emptyTrack();
      this.#holes = [];
      this.#readAt = seenStart ? carMs / 1000 : 0;
      this.#start = null;
      this.#searchedMs = 0;
    }
    this.#holes = this.#holesUntil(carMs);
    this.#readAt = carMs / 1000;
    if (fix && fix.time > (this.#track.time.at(-1) ?? 0)) addFix(this.#track, fix);
  }

  /** The laps when the car's clock says `carMs`, or nothing on a track without a start line. */
  at(carMs: number): LiveLaps | undefined {
    const found = this.#findStart(carMs);
    if (!found) return undefined;
    const holes = this.#holesUntil(carMs);
    const isHidden = (from: number, to: number) =>
      holes.some(([start, end]) => start < to && from < end);
    const wasSeen = (moment: number) => !isHidden(moment, moment);

    const ends = [...found.crossings, carMs / 1000];
    const laps = ends.slice(1).map((to, i) => {
      const from = ends[i];
      const timed = wasSeen(from) && wasSeen(to);
      return { seconds: to - from, timed, holed: isHidden(from, to) };
    });
    const done = laps.slice(0, -1);
    const best = done
      .filter(({ timed, holed }) => timed && !(holed && done.length === 1))
      .reduce((least, { seconds }) => Math.min(least, seconds), Number.POSITIVE_INFINITY);
    const hasBest = Number.isFinite(best);
    const mayBeSeveral = (lap: (typeof laps)[number]) =>
      lap.holed && !(hasBest && lap.seconds <= best * SEVERAL_LAPS);
    const timeOf = (lap: (typeof laps)[number] | undefined) =>
      lap?.timed && !mayBeSeveral(lap) ? lap.seconds : null;

    const shortest = hasBest ? best : SHORTEST_LAP_SECONDS;
    const missedFirst = holes.some(([from, to]) => from < ends[0] && to - from > shortest);
    return {
      count: done.length,
      atLeast: missedFirst || laps.some(mayBeSeveral),
      last: timeOf(done.at(-1)),
      best: hasBest ? best : null,
      current: timeOf(laps.at(-1)),
      line: found.line,
    };
  }

  #holesUntil(carMs: number) {
    const [from, to] = [this.#readAt ?? 0, carMs / 1000];
    return to - from > HOLE_SECONDS
      ? [...this.#holes, [from, to] as [number, number]]
      : this.#holes;
  }

  #findStart(carMs: number) {
    if (carMs - this.#searchedMs < SEARCH_MS) return this.#start;
    this.#searchedMs = carMs;
    this.#start = null;
    for (const { lines } of this.#tracks()) {
      const gate = gateAt(this.#track, lines[0]);
      if (!gate) continue;
      this.#start = { line: gate.points, crossings: gate.crossings.map(({ time }) => time) };
      break;
    }
    return this.#start;
  }
}
