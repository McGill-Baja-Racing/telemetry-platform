import {
  isDriving,
  largest,
  type Moment,
  middle,
  quantile,
  type Range,
  type Second,
} from "./seconds.ts";

export const SHOCKS = [
  "front_lin_pot_1",
  "front_lin_pot_2",
  "rear_lin_pot_1",
  "rear_lin_pot_2",
] as const;
export const ACCELERATIONS = ["accelX", "accelY", "accelZ"] as const;

/** In mm: the pots are logged in whole ones, so a still shock can flicker by one. */
const MOVED = 2;
/** In mm. The pots read 0 to 100; older firmware logged other sensors under their CAN IDs. */
export const POT_TOP = 110;
/** Seconds between two events of a list, or one landing would fill it. */
const APART = 3;
const LISTED = 10;

type Shock = (typeof SHOCKS)[number];
type Reading = { run: number; at: number; range: Range };

/** The largest events, leaving out those that come right before or after a larger one. */
function distinct<Event extends Moment>(events: Event[], sizeOf: (event: Event) => number) {
  const kept: Event[] = [];
  for (const event of largest(events, events.length, sizeOf)) {
    const near = ({ run, from }: Event) => run === event.run && Math.abs(from - event.from) < APART;
    if (!kept.some(near)) kept.push(event);
    if (kept.length === LISTED) break;
  }
  return kept;
}

/** How far a shock went in each second and the one before it. */
function movesOf(shock: Shock, readings: Reading[]) {
  return readings.map(({ run, at, range }, i) => {
    const before = readings[i - 1];
    const near = before?.run === run && at - before.at < 1.5 ? before.range : range;
    const [low, high] = [Math.min(range.min, near.min), Math.max(range.max, near.max)];
    return { shock, run, from: Math.max(at - 1, 0), to: at + 1, low, high };
  });
}

/** The readings of a shock while driving, in the runs where they can be a shock's. */
function readingsOf(shock: Shock, seconds: Second[]) {
  const runs = Map.groupBy(
    seconds.flatMap((second): Reading[] => {
      const range = second[shock];
      return range ? [{ run: second.run, at: second.at, range }] : [];
    }),
    ({ run }) => run,
  );
  return [...runs.values()]
    .filter((list) => list.every(({ range }) => range.min >= 0 && range.max <= POT_TOP))
    .flat();
}

function shockOf(readings: Reading[]) {
  return {
    low: readings.reduce((low, { range }) => Math.min(low, range.min), Number.POSITIVE_INFINITY),
    high: readings.reduce((high, { range }) => Math.max(high, range.max), 0),
    usual: quantile(
      readings.map(({ range }) => middle(range)),
      0.5,
    ),
    /** The share of the seconds driven in which it moved. */
    moving: readings.filter(({ range }) => range.max - range.min >= MOVED).length / readings.length,
  };
}

/** The highest reading of each axis in a second, whatever its sign, in g. */
function hitsOf(seconds: Second[]) {
  return seconds.flatMap((second) => {
    const axes = ACCELERATIONS.map((axis) => {
      const range = second[axis];
      return range ? Math.max(Math.abs(range.min), Math.abs(range.max)) : null;
    });
    if (axes.every((axis) => axis === null)) return [];
    const [x, y, z] = axes;
    return [{ run: second.run, from: second.at, to: second.at + 1, x, y, z }];
  });
}

/**
 * How far the shocks went while driving, and the hardest hits. A pot that mostly reads 0 has no
 * signal and jumps when its contact comes back, which is no move of the shock.
 */
export function suspensionOf(seconds: Second[]) {
  const driving = seconds.filter(isDriving);
  const read = SHOCKS.map((shock) => ({ shock, readings: readingsOf(shock, driving) })).filter(
    ({ readings }) => readings.length > 0,
  );
  const moves = read
    .filter(({ readings }) => shockOf(readings).usual !== 0)
    .flatMap(({ shock, readings }) => movesOf(shock, readings))
    .filter(({ low, high }) => high - low >= MOVED);
  const runs = [...new Set(read.flatMap(({ readings }) => readings.map(({ run }) => run)))];
  return {
    shocks: read.map(({ shock, readings }) => ({ shock, ...shockOf(readings) })),
    /** The same for each run, in the order of `shocks`, or null without that shock. */
    runs: runs.map((run) => ({
      run,
      shocks: read.map(({ readings }) => {
        const own = readings.filter((reading) => reading.run === run);
        return own.length ? shockOf(own) : null;
      }),
    })),
    moves: distinct(moves, ({ low, high }) => high - low),
    hits: distinct(hitsOf(driving), ({ x, y, z }) => Math.max(x ?? 0, y ?? 0, z ?? 0)),
  };
}
