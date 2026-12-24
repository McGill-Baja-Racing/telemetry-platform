import { setTimeout as sleep } from "node:timers/promises";
import { isDownloading } from "../collector/collector.ts";
import { readCalculated } from "../formulas/calculate.ts";
import { evaluate, type Series } from "../formulas/evaluate.ts";
import { isInstant, signalsIn } from "../formulas/expression.ts";
import { type LiveSample, MasterError } from "../master/client.ts";
import { readTracks } from "../tracks/routes.ts";
import { type Car, physical } from "./car.ts";
import { fixIn, LapTimer, type LiveLaps } from "./laps.ts";
import { type Ground, type LivePlace, type TrackPart, Whereabouts } from "./place.ts";

/** Between two empty rows while the car sends nothing: they keep the time going on the charts. */
const EMPTY_MS = 500;
/** Always left between two reads, for the master to answer someone else. */
const PAUSE_MS = 10;
const CLOCK_WAIT_MS = 2_000;
/** As often as the GPS has a fix. */
const FOLLOW_HZ = 5;
/** Someone may add a formula or move a line while the car drives. */
const KEPT_MS = 5_000;

/**
 * What arrived since the viewer's row before, `at` a time in ms: the values by signal, and the
 * ground the car had not driven on yet, all of it for a new viewer. The laps are for a track that
 * has a start line, and the place for a car that had a GPS fix.
 */
export type LiveRow = {
  at: number;
  values: Record<string, number>;
  laps?: LiveLaps;
  place?: LivePlace;
  track?: TrackPart;
};

/** The calculated signals that the latest sample of each signal gives: a run has the others. */
export const readLiveFormulas = async () =>
  (await readCalculated()).filter(({ node }) => isInstant(node));

/** The last list `read` gave, at once. It is read again behind once it is old. */
function kept<T>(read: () => Promise<T[]>) {
  let list: T[] = [];
  let readAt = Number.NEGATIVE_INFINITY;
  return () => {
    if (performance.now() - readAt > KEPT_MS) {
      readAt = performance.now();
      read().then(
        (found) => {
          list = found;
        },
        // Live goes on without them: a database yet to be migrated has no lines.
        () => {},
      );
    }
    return list;
  };
}

type Viewer = {
  /** Rows a second. */
  rate: number;
  send: (row: LiveRow) => Promise<unknown>;
};

/** `points` is how many of `ground` were sent. */
type Progress = { sentAt: number; sending: boolean; ground?: Ground; points: number };

/** What the viewer lacks of `ground`, or nothing when it has it all. */
function trackSince({ ground: sent, points }: Progress, ground: Ground): TrackPart | undefined {
  const { lat, lon, starts } = ground.outline;
  const from = sent === ground ? points : 0;
  if (sent === ground && from === lat.length) return undefined;
  return { from, lat: lat.slice(from), lon: lon.slice(from), starts: starts.slice(from) };
}

/**
 * Gives the car's live data to every viewer. The master takes one: this reads it once, as often as
 * the fastest viewer asks. A log being collected goes first.
 */
export class Relay {
  /** Set when the master refuses, since something else reads its live data. */
  #refusal: string | null = null;
  readonly car: Car;
  readonly #formulas = kept(readLiveFormulas);
  readonly #laps = new LapTimer(kept(readTracks));
  /** The log that `#whereabouts` is about. */
  #log: string | null = null;
  #whereabouts = new Whereabouts();
  readonly #viewers = new Map<Viewer, Progress>();
  readonly #latest = new Map<string, { value: number; sequence: number; at: number }>();
  #running = false;

  constructor(car: Car) {
    this.car = car;
  }

  /** Why nothing comes from a car that records. */
  get problem() {
    return isDownloading() ? "Live data is back once this log is off the car" : this.#refusal;
  }

  /** Where the car being recorded is, or nothing before its first fix. */
  get place() {
    const carMs = this.car.clockAt(performance.now());
    return carMs === null ? undefined : this.#whereabouts.at(carMs / 1000);
  }

  /** Sends rows to `viewer` until the function it returns is called. */
  watch(viewer: Viewer) {
    this.#viewers.set(viewer, { sentAt: Date.now(), sending: false, points: 0 });
    if (!this.#running) void this.#run();
    return () => {
      this.#viewers.delete(viewer);
    };
  }

  /** Reads live while the car records, watched or not: its laps count from the start. */
  follow() {
    return this.watch({ rate: FOLLOW_HZ, send: async () => {} });
  }

  /** Reads live until the car has told its clock anew, or gives up after 2 s. */
  async readClock() {
    const since = performance.now();
    const leave = this.watch({ rate: 20, send: async () => {} });
    const waited = () => performance.now() - since;
    while (this.car.clockAgeMs > waited() && waited() < CLOCK_WAIT_MS) await sleep(20);
    leave();
  }

  async #run() {
    this.#running = true;
    while (this.#viewers.size > 0) await this.#readWhileWatched();
    this.#running = false;
  }

  async #readWhileWatched() {
    let token: string | null = null;
    while (this.#viewers.size > 0) {
      const startedAt = performance.now();
      let intervalMs = EMPTY_MS;
      try {
        if (this.car.read().state === "recording" && !isDownloading()) {
          token ??= await this.#start();
          this.#take(await this.car.readLive(token), await this.car.signals());
          intervalMs = 1000 / Math.max(...[...this.#viewers.keys()].map(({ rate }) => rate));
          this.#refusal = null;
        }
      } catch (error) {
        token = null;
        this.#refusal = error instanceof MasterError && error.status === 503 ? error.message : null;
      }
      this.#publish();
      await sleep(Math.max(intervalMs - (performance.now() - startedAt), PAUSE_MS));
    }
    if (token) await this.car.master.stopLive(token).catch(() => {});
  }

  #start() {
    this.#latest.clear();
    return this.car.master.startLive();
  }

  #take(samples: LiveSample[], signals: Awaited<ReturnType<Car["signals"]>>) {
    const at = Date.now();
    const keep = (name: string, value: number, sequence: number) => {
      if (this.#latest.get(name)?.sequence === sequence) return;
      this.#latest.set(name, { value, sequence, at });
    };
    const read = new Map<string, Series>();
    for (const { canId, value, sequence, timestampMs } of samples) {
      const name = signals.get(canId)?.name;
      if (!name) continue;
      const inUnits = physical(canId, value);
      keep(name, inUnits, sequence);
      read.set(name, { ms: Float64Array.of(timestampMs), values: Float64Array.of(inUnits) });
    }
    for (const { key, node } of this.#formulas()) {
      if (!signalsIn(node).every((name) => read.has(name))) continue;
      const { ms, values } = evaluate(node, read) as Series;
      if (ms.length > 0) keep(key, values[0], ms[0]);
    }
    const carMs = this.car.clockAt(performance.now());
    const { file, seenStart } = this.car.log;
    if (carMs === null) return;
    const fix = fixIn(samples);
    this.#laps.take(file, seenStart, carMs, fix);
    if (file !== this.#log) {
      this.#log = file;
      this.#whereabouts = new Whereabouts();
    }
    this.#whereabouts.take(carMs / 1000, fix);
  }

  #publish() {
    const now = Date.now();
    const carMs = this.car.clockAt(performance.now());
    const laps = carMs === null ? undefined : this.#laps.at(carMs);
    const { place } = this;
    const { ground } = this.#whereabouts;
    for (const [viewer, progress] of this.#viewers) {
      // Reads are never exactly on time: a row due in less than half a read goes now.
      const isDue = now - progress.sentAt >= 1000 / viewer.rate - PAUSE_MS;
      if (!isDue || progress.sending) continue;
      const arrived = [...this.#latest].filter(([, { at }]) => at > progress.sentAt);
      const values = Object.fromEntries(arrived.map(([name, { value }]) => [name, value]));
      const track = trackSince(progress, ground);
      Object.assign(progress, {
        sentAt: now,
        sending: true,
        ground,
        points: ground.outline.lat.length,
      });
      void viewer.send({ at: now, values, laps, place, track }).finally(() => {
        progress.sending = false;
      });
    }
  }
}
