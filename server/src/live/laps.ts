import type { LiveSample } from "../master/client.ts";
import {
  addFix,
  CAN_ID_LATITUDE,
  CAN_ID_LONGITUDE,
  CAN_ID_SPEED,
  emptyTrack,
  gateAt,
  type Point,
} from "../recordings/track.ts";
import { physical } from "./car.ts";

/** The GPS can fall back to one fix a second: up to twice that, a line crossed is still timed. */
const HOLE_SECONDS = 2;
/** With a hole in it, a lap this many times the best one may be several: a crossing was missed. */
const SEVERAL_LAPS = 1.5;
/** Before a first lap tells how long they are, a longer hole may hide one. */
const SHORTEST_LAP_SECONDS = 30;
/** Finding the crossings takes 2 ms per track the team knows, after four hours. */
const SEARCH_MS = 1000;

/** Seconds, null when the car was out of range as it crossed the line. */
export type LiveLaps = {
  /** The laps seen: `atLeast` when some may have been driven out of range. */
  count: number;
  atLeast: boolean;
  last: number | null;
  best: number | null;
  /** Since the car crossed the start line. */
  current: number | null;
};

/**
 * Times the laps of the recording in progress as the run will, once imported: from the same fixes
 * and the same start line. What the car did out of range is left out rather than guessed.
 */
export class LapTimer {
  /** The start and sector lines of each track, oldest first. */
  readonly #tracks: () => { lines: Point[] }[];
  #log: string | null = null;
  #track = emptyTrack();
  /** When nothing was read, in seconds on the car's clock, as `#track` counts them. */
  #holes: [from: number, to: number][] = [];
  #readAt: number | null = null;
  /** When the car crossed the start line, or null without one. */
  #crossings: number[] | null = null;
  #searchedMs = 0;

  constructor(tracks: () => { lines: Point[] }[]) {
    this.#tracks = tracks;
  }

  /** Adds what was read at `carMs`. Another log starts over: `seen` is whether it just started. */
  take(log: string | null, seen: boolean, carMs: number, samples: LiveSample[]) {
    if (log !== this.#log) {
      this.#log = log;
      this.#track = emptyTrack();
      this.#holes = [];
      this.#readAt = seen ? carMs / 1000 : 0;
      this.#crossings = null;
      this.#searchedMs = 0;
    }
    this.#holes = this.#holesUntil(carMs);
    this.#readAt = carMs / 1000;

    const [speed, lat, lon] = [CAN_ID_SPEED, CAN_ID_LATITUDE, CAN_ID_LONGITUDE].map((canId) =>
      samples.find((sample) => sample.canId === canId),
    );
    if (!speed || !lat || !lon) return;
    const time = speed.timestampMs / 1000;
    const isNew = time > (this.#track.time.at(-1) ?? 0);
    // Read between the three samples of a fix, it is whole the next time.
    const isWhole = [lat, lon].every(({ timestampMs }) => timestampMs === speed.timestampMs);
    if (!isNew || !isWhole) return;
    addFix(this.#track, {
      time,
      lat: physical(lat.canId, lat.value),
      lon: physical(lon.canId, lon.value),
      speed: physical(speed.canId, speed.value),
    });
  }

  /** The laps when the car's clock says `carMs`, or nothing on a track without a start line. */
  at(carMs: number): LiveLaps | undefined {
    const crossings = this.#findCrossings(carMs);
    if (!crossings) return undefined;
    const holes = this.#holesUntil(carMs);
    const isHidden = (from: number, to: number) =>
      holes.some(([start, end]) => start < to && from < end);

    // The last one is the lap in progress.
    const ends = [...crossings, carMs / 1000];
    const laps = ends.slice(1).map((to, i) => {
      const from = ends[i];
      const timed = !isHidden(from, from) && !isHidden(to, to);
      return { seconds: to - from, timed, holed: isHidden(from, to) };
    });
    const done = laps.slice(0, -1);
    const best = done
      .filter(({ timed, holed }) => timed && !(holed && done.length === 1))
      .reduce((least, { seconds }) => Math.min(least, seconds), Number.POSITIVE_INFINITY);
    const hasBest = Number.isFinite(best);
    // Alone, a lap with a hole has none to be compared with.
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
    };
  }

  /** The holes, with the one that goes on at `carMs`. */
  #holesUntil(carMs: number) {
    const [from, to] = [this.#readAt ?? 0, carMs / 1000];
    return to - from > HOLE_SECONDS
      ? [...this.#holes, [from, to] as [number, number]]
      : this.#holes;
  }

  #findCrossings(carMs: number) {
    if (carMs - this.#searchedMs < SEARCH_MS) return this.#crossings;
    this.#searchedMs = carMs;
    this.#crossings = null;
    for (const { lines } of this.#tracks()) {
      const gate = gateAt(this.#track, lines[0]);
      if (!gate) continue;
      this.#crossings = gate.crossings.map(({ time }) => time);
      break;
    }
    return this.#crossings;
  }
}
