import { sql } from "../db/index.ts";
import { CAN_ID_SPEED } from "../recordings/track.ts";
import { divisorOf } from "../recordings/units.ts";

/** The signals the team pages read, by CAN ID. */
export const CAN_IDS = {
  speed: CAN_ID_SPEED,
  frontBrake: 0x0b1,
  rearBrake: 0x0b2,
  accelX: 0x0b3,
  accelY: 0x0b4,
  accelZ: 0x0b5,
  bearing: 0x0b9,
  engine: 0x0bb,
  aim: 0x703,
  front_lin_pot_1: 0x0bd,
  front_lin_pot_2: 0x0be,
  rear_lin_pot_1: 0x0bf,
  rear_lin_pot_2: 0x0c9,
};
export type SignalKey = keyof typeof CAN_IDS;

/** In km/h. Slower than this, the car is pushed, parked or on stands. */
export const DRIVING_SPEED = 10;
/** In km/h, as the run page counts a stop: a parked car's GPS speed is not quite zero. */
export const STOPPED_SPEED = 3;

/** The lowest and highest value of a signal in a second, and whether the lowest came first. */
export type Range = { min: number; max: number; minFirst: boolean };

/** A second of a run, `at` seconds from its start, with the signals that have a sample in it. */
export type Second = { run: number; at: number } & { [Key in SignalKey]?: Range };

/** A part of a run, in seconds from its start. */
export type Moment = { run: number; from: number; to: number };

/** Every second of `runs`, in time order, from `sample_seconds`. */
export async function readSeconds(runs: number[], keys: SignalKey[]) {
  const byCanId = new Map(keys.map((key) => [CAN_IDS[key], key]));
  const rows = await sql<(Range & { run: number; at: number; canId: number })[]>`
    select recording_id as run, extract(epoch from time - started_at)::float8 as at,
      can_id as "canId", min, max, min_first as "minFirst"
    from sample_seconds join recordings on recordings.id = recording_id
    where recording_id in ${sql(runs)} and can_id in ${sql([...byCanId.keys()])}
    order by started_at, recording_id, time
  `;
  const seconds: Second[] = [];
  for (const { run, at, canId, min, max, minFirst } of rows) {
    const before = seconds.at(-1);
    const second = before?.run === run && before.at === at ? before : { run, at };
    if (second !== before) seconds.push(second);
    const divisor = divisorOf(canId);
    const key = byCanId.get(canId) as SignalKey;
    second[key] = { min: min / divisor, max: max / divisor, minFirst };
  }
  return seconds;
}

/** Whether the car was driving in that second. */
export function isDriving({ speed }: Second) {
  return speed !== undefined && speed.max >= DRIVING_SPEED;
}

/** Halfway between the lowest and highest value of a second, which stands for that second. */
export const middle = ({ min, max }: Range) => (min + max) / 2;

/** The value that `share` of `values` are under, such as 0.5 for the median, or null for none. */
export function quantile(values: number[], share: number) {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const place = (sorted.length - 1) * share;
  const [below, above] = [sorted[Math.floor(place)], sorted[Math.ceil(place)]];
  return below + (above - below) * (place - Math.floor(place));
}

/** The `count` largest of `list`, largest first. */
export function largest<T>(list: T[], count: number, sizeOf: (item: T) => number) {
  return list.toSorted((a, b) => sizeOf(b) - sizeOf(a)).slice(0, count);
}
