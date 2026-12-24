import { type Point, planeAt } from "../recordings/track.ts";
import { STOPPED_SPEED } from "../teams/seconds.ts";
import { type Fix, HOLE_SECONDS, SHORTEST_LAP_SECONDS } from "./laps.ts";

/** In km/h. A stop goes on under it: the speed of a parked car wanders over 3 now and then. */
const MOVING_SPEED = 5;
/** The car moves again once it has kept that speed this long: a parked car's GPS has spikes. */
const RESTART_SECONDS = 2;
/** Shorter ones are slow corners. In the team's real runs, a stop hardly ever lasts 3 to 10 s. */
const STOP_SECONDS = 5;
/** Further than 99 % of the parked fixes drift in half a minute. */
const SAME_PLACE_METRES = 10;

/** The longest real race takes 1,944 points of 2 m in its first hour, and 1,288 of 4 m after four. */
const MOST_POINTS = 2000;
const FINEST_METRES = 2;

/** The last fix of the car, what it was doing then, and how old that is. */
export type LivePlace = {
  lat: number;
  lon: number;
  /** km/h. */
  speed: number;
  /** Seconds since that fix. */
  age: number;
  /** What went silent when it is not where the car is now: the car itself, or only its GPS. */
  lost: "car" | "gps" | null;
  /** Null while it drives. `atLeast` when nobody saw it come to its stop. */
  stopped: { seconds: number; atLeast: boolean } | null;
};

/** Lines through the ground driven: `starts` says of each point whether a line starts there. */
export type Outline = { lat: number[]; lon: number[]; starts: boolean[] };

/** What a page adds to the outline it has, of which it keeps the first `from` points. */
export type TrackPart = Outline & { from: number };

/** The fix it began at, and since when the car looks like it moves again. */
type Stop = Fix & { atLeast: boolean; movingSince?: number };

function metresFrom(origin: Point) {
  const { east, north } = planeAt(origin);
  return ({ lat, lon }: Point) => Math.hypot(east(lon), north(lat));
}

/**
 * The ground the car has driven on: a point is kept where none was, so that laps driven again and
 * again add nothing. Once there are too many, they are thinned to twice as far apart. A line starts
 * and ends on the ground it leaves and joins, so that a lap closes.
 */
export class Ground {
  readonly outline: Outline = { lat: [], lon: [], starts: [] };
  readonly #metres: number;
  /** The point the car was last at, or null when it was lost since. */
  #left: Point | null = null;
  /** Whether that is the last one, the end of a line that goes on. */
  #isOpen = false;

  constructor(metres = FINEST_METRES) {
    this.#metres = metres;
  }

  /** This ground with one more point: another one when it had to be thinned. */
  with(point: Point): Ground {
    this.#add(point);
    const { lat, lon, starts } = this.outline;
    if (lat.length <= MOST_POINTS) return this;
    const thinned = new Ground(this.#metres * 2);
    starts.forEach((isStart, i) => {
      if (isStart) thinned.cut();
      thinned.#add({ lat: lat[i], lon: lon[i] });
    });
    return thinned;
  }

  /** Nobody knows which way the car went to the next point. */
  cut() {
    this.#left = null;
  }

  #add(point: Point) {
    const { lat, lon } = this.outline;
    const metresTo = metresFrom(point);
    const known = lat.findIndex((at, i) => metresTo({ lat: at, lon: lon[i] }) < this.#metres);
    if (known < 0) {
      if (this.#left && !this.#isOpen) this.#push(this.#left, true);
      this.#push(point, !this.#left);
      this.#left = point;
      this.#isOpen = true;
      return;
    }
    const place = { lat: lat[known], lon: lon[known] };
    const isEnd = known === lat.length - 1;
    if (this.#left && this.#isOpen && !isEnd) this.#push(place, false);
    this.#left = place;
    this.#isOpen = isEnd;
  }

  #push({ lat, lon }: Point, isStart: boolean) {
    this.outline.lat.push(lat);
    this.outline.lon.push(lon);
    this.outline.starts.push(isStart);
  }
}

/**
 * Where the car is in one recording, whether it moves, and the ground it has covered. Times are
 * seconds on the car's clock. What it did out of range is said to be unknown, never guessed.
 */
export class Whereabouts {
  #ground = new Ground();
  #last: Fix | null = null;
  #stop: Stop | null = null;
  #readAt = Number.NEGATIVE_INFINITY;

  get ground() {
    return this.#ground;
  }

  /** Adds what was read at `now`: no fix when the GPS has none, or none that is new. */
  take(now: number, fix: Fix | null) {
    this.#readAt = now;
    if (!fix || (this.#last && fix.time <= this.#last.time)) return;
    const unseen = fix.time - (this.#last?.time ?? Number.NEGATIVE_INFINITY);
    this.#stop = this.#stopAfter(fix, unseen);
    this.#last = fix;
    if (unseen > HOLE_SECONDS) this.#ground.cut();
    // A parked car's fixes wander off the ground it drove on.
    if (fix.speed >= STOPPED_SPEED) this.#ground = this.#ground.with(fix);
  }

  /** The car's place at `now`, or nothing before its first fix. */
  at(now: number): LivePlace | undefined {
    if (!this.#last) return undefined;
    const { time, lat, lon, speed } = this.#last;
    const age = Math.max(now - time, 0);
    const silent = now - this.#readAt > HOLE_SECONDS ? "car" : "gps";
    const seconds = this.#stop ? time - this.#stop.time : 0;
    return {
      lat,
      lon,
      speed,
      age,
      lost: age > HOLE_SECONDS ? silent : null,
      stopped:
        this.#stop && seconds >= STOP_SECONDS ? { seconds, atLeast: this.#stop.atLeast } : null,
    };
  }

  /** `unseen` is the seconds since the fix before. */
  #stopAfter(fix: Fix, unseen: number): Stop | null {
    const isSlow = fix.speed < STOPPED_SPEED;
    const begun = isSlow ? { ...fix, atLeast: unseen > HOLE_SECONDS } : null;
    const stop = this.#stop;
    if (!stop) return begun;
    if (unseen > HOLE_SECONDS) {
      // Too short for a lap, and still there: it has not moved.
      const isSame = unseen < SHORTEST_LAP_SECONDS && metresFrom(stop)(fix) < SAME_PLACE_METRES;
      return isSlow && isSame ? stop : begun;
    }
    if (fix.speed < MOVING_SPEED) return { ...stop, movingSince: undefined };
    const movingSince = stop.movingSince ?? fix.time;
    return fix.time - movingSince >= RESTART_SECONDS ? null : { ...stop, movingSince };
  }
}
