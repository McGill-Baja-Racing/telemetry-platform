import {
  DRIVING_SPEED,
  largest,
  type Moment,
  quantile,
  type Second,
  STOPPED_SPEED,
} from "./seconds.ts";

/** In psi. The sensors read a few psi with the pedal released. */
export const PRESSED = 100;
/** Under this front pressure, a few psi of sensor offset change the share of the rear too much. */
const LEAST_FOR_RATIO = 200;
/** The rear sensor reads no higher than about 1,550 psi, whatever the pressure is. */
const REAR_SENSOR_TOP = 1500;

type Braking = Moment & {
  /** The highest pressure of each circuit, in psi, or null without its sensor. */
  front: number | null;
  rear: number | null;
  /** The highest rear pressure over the highest front one, or null when they do not tell. */
  ratio: number | null;
  /** In km/h, just before and by the end. */
  speedBefore: number;
  speedAfter: number;
};

/**
 * The brake pressures in a second when the pedal is pressed, or undefined. Drivers press hardest
 * once stopped, to hold the car, which says nothing about how it brakes.
 */
function pressed({ speed, frontBrake, rearBrake }: Second) {
  if (speed && speed.max < STOPPED_SPEED) return undefined;
  const circuits = [frontBrake, rearBrake].filter((range) => range !== undefined);
  return circuits.some(({ max }) => max > PRESSED) ? circuits : undefined;
}

const higher = (a: number | null, b: number | undefined) =>
  b === undefined ? a : Math.max(a ?? b, b);

function ratioOf({ front, rear }: { front: number | null; rear: number | null }) {
  if (front === null || rear === null) return null;
  return front >= LEAST_FOR_RATIO && rear < REAR_SENSOR_TOP ? rear / front : null;
}

/**
 * Each time the driver braked while the car was driving. A second can hold the end of a braking or
 * the start of one, which the order of its lowest and highest pressure tells.
 */
function brakingsOf(seconds: Second[]) {
  const brakings: Braking[] = [];
  let current: Braking | undefined;
  seconds.forEach((second, i) => {
    const circuits = pressed(second);
    if (!circuits) {
      current = undefined;
      return;
    }
    const { run, at, speed, frontBrake, rearBrake } = second;
    const [before, after] = [seconds[i - 1], seconds[i + 1]].map((near) =>
      near?.run === run ? near.speed : undefined,
    );
    const pressedAgain =
      circuits.every(({ min }) => min <= PRESSED) && circuits.some(({ minFirst }) => minFirst);
    if (current?.run !== run || at - current.to >= 1 || pressedAgain) {
      const speedBefore = Math.max(speed?.max ?? 0, before?.max ?? 0);
      const none = { front: null, rear: null, ratio: null };
      current = { run, from: at, to: at, ...none, speedBefore, speedAfter: speedBefore };
      brakings.push(current);
    }
    current.to = at + 1;
    current.front = higher(current.front, frontBrake?.max);
    current.rear = higher(current.rear, rearBrake?.max);
    current.ratio = ratioOf(current);
    current.speedAfter = Math.min(
      speed?.min ?? current.speedAfter,
      after?.min ?? current.speedAfter,
    );
  });
  return brakings.filter(({ speedBefore }) => speedBefore >= DRIVING_SPEED);
}

/** Fewer brakings than this at each end of a run do not tell a drift from chance. */
const FEWEST_TO_COMPARE = 5;

/** The usual share of the rear, at the start and at the end of a run when it has enough brakings. */
function balanceOf(brakings: Braking[]) {
  const ratios = brakings.flatMap(({ ratio }) => ratio ?? []);
  const third = Math.floor(ratios.length / 3);
  const enough = third >= FEWEST_TO_COMPARE;
  return {
    /** Whether enough brakings tell the ratio to set it against another day's. */
    comparable: ratios.length >= FEWEST_TO_COMPARE,
    ratio: quantile(ratios, 0.5),
    ratioAtStart: enough ? quantile(ratios.slice(0, third), 0.5) : null,
    ratioAtEnd: enough ? quantile(ratios.slice(-third), 0.5) : null,
  };
}

const force = ({ front, rear }: Braking) => (front ?? 0) + (rear ?? 0);

export function brakesOf(seconds: Second[]) {
  const brakings = brakingsOf(seconds);
  const { ratio, comparable } = balanceOf(brakings);
  return {
    count: brakings.length,
    ratio,
    comparable,
    highestFront: largest(brakings, 1, ({ front }) => front ?? 0).at(0),
    highestRear: largest(brakings, 1, ({ rear }) => rear ?? 0).at(0),
    hardest: largest(brakings, 10, force),
    runs: [...Map.groupBy(brakings, ({ run }) => run)].map(([run, list]) => ({
      run,
      count: list.length,
      hardest: largest(list, 1, force)[0],
      ...balanceOf(list),
    })),
  };
}
