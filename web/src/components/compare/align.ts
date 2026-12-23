import { indexAt, type Range } from "../chart/view.ts";
import type { Lap, Samples } from "../run/run.ts";

export type Axis = "distance" | "time";

/**
 * A lap, the samples loaded for it, and its run's GPS track in seconds and metres. A `whole` run
 * stands for a lap without a start line: from when the car moves to the end of the run.
 */
export type LapData = {
  lap: Lap;
  samples: Samples;
  track: { time: number[]; distance: number[] };
  whole?: boolean;
};

type Values = Record<string, (number | null)[]>;

/** Two laps on one x axis, in metres or seconds into the lap. */
export type Aligned = {
  x: number[];
  values: [Values, Values];
  /**
   * Seconds the first lap is behind the second there, negative when it is ahead. None for whole
   * runs, which start at no common place.
   */
  delta?: (number | null)[];
};

/** `ys` at `x` on the line through the points of the sorted `xs`, flat past either end. */
function interpolate(xs: number[], ys: number[], x: number) {
  const i = indexAt(xs, x);
  if (x <= xs[i] || i + 1 >= xs.length) return ys[i];
  return ys[i] + ((x - xs[i]) / (xs[i + 1] - xs[i])) * (ys[i + 1] - ys[i]);
}

/**
 * The lap's GPS fixes in seconds and metres into the lap, stretched to `length` metres: GPS
 * measures the same lap a few metres longer or shorter, and both laps must end together.
 */
function fixesOf({ lap, track }: LapData, length: number) {
  const start = interpolate(track.time, track.distance, lap.start);
  const scale = length / lap.distance;
  const time = [0];
  const distance = [0];
  for (let i = indexAt(track.time, lap.start) + 1; track.time[i] < lap.end; i++) {
    time.push(track.time[i] - lap.start);
    distance.push((track.distance[i] - start) * scale);
  }
  time.push(lap.end - lap.start);
  distance.push(length);
  return { time, distance };
}

/**
 * The values at `positions` in `cells` equal cells across `range`, two per cell: the lowest and the
 * highest in the order they happened, so a one-sample peak still shows. Null where a cell is empty.
 */
function resample(positions: number[], values: (number | null)[], cells: number, range: Range) {
  const [start, end] = range;
  const low = new Array<number>(cells).fill(-1);
  const high = new Array<number>(cells).fill(-1);
  positions.forEach((position, i) => {
    const value = values[i];
    const cell = Math.min(Math.floor(((position - start) / (end - start)) * cells), cells - 1);
    if (value === null || cell < 0 || position > end) return;
    if (low[cell] < 0 || value < (values[low[cell]] as number)) low[cell] = i;
    if (high[cell] < 0 || value > (values[high[cell]] as number)) high[cell] = i;
  });
  return low.flatMap((lowest, cell) => {
    const highest = high[cell];
    if (lowest < 0) return [null, null];
    return lowest <= highest
      ? [values[lowest], values[highest]]
      : [values[highest], values[lowest]];
  });
}

/** Where the axis ends: the first lap's length, or the longer one's time, or whole run. */
export function axisEnd(axis: Axis, [first, second]: [LapData, LapData]) {
  if (axis === "time")
    return Math.max(first.lap.end - first.lap.start, second.lap.end - second.lap.start);
  return first.whole ? Math.max(first.lap.distance, second.lap.distance) : first.lap.distance;
}

/**
 * Puts two laps on one axis of about `points` positions across `range`, all of it by default. By
 * distance, the second lap is stretched to the first one's length, but not a whole run.
 */
export function align(
  axis: Axis,
  laps: [LapData, LapData],
  points: number,
  range: Range = [0, axisEnd(axis, laps)],
): Aligned {
  const { whole } = laps[0];
  const [a, b] = laps.map((side) => fixesOf(side, (whole ? side : laps[0]).lap.distance));
  const durations = laps.map(({ lap }) => lap.end - lap.start);
  const cells = Math.max(Math.floor(points / 2), 1);
  const [start, end] = range;
  // Evenly across, both ends included, so the delta ends on the difference in lap time.
  const x = Array.from(
    { length: cells * 2 },
    (_, i) => start + (i * (end - start)) / (cells * 2 - 1),
  );

  const [first, second] = laps.map(({ lap, samples }, side) => {
    const fixes = side === 0 ? a : b;
    const into = samples.time.map((time) => time - lap.start);
    const positions =
      axis === "distance"
        ? into.map((time) => interpolate(fixes.time, fixes.distance, time))
        : into;
    const entries = Object.entries(samples.values);
    return Object.fromEntries(
      entries.map(([name, list]) => [name, resample(positions, list, cells, range)]),
    );
  });

  if (whole) return { x, values: [first, second] };
  const delta = x.map((at) => {
    if (axis === "distance")
      return interpolate(a.distance, a.time, at) - interpolate(b.distance, b.time, at);
    if (at > durations[0]) return null;
    return at - interpolate(b.distance, b.time, interpolate(a.time, a.distance, at));
  });
  return { x, values: [first, second], delta };
}
