import { setTimeout as sleep } from "node:timers/promises";
import { isDownloading } from "../collector/collector.ts";
import { type LiveSample, MasterError } from "../master/client.ts";
import { type Car, physical } from "./car.ts";

/** Between two empty rows while the car sends nothing: they keep the time going on the charts. */
const EMPTY_MS = 500;
/** Always left between two reads, for the master to answer someone else. */
const PAUSE_MS = 10;

/** The values that arrived since the viewer's row before, by signal, `at` a time in ms. */
export type LiveRow = { at: number; values: Record<string, number> };

type Viewer = {
  /** Rows a second. */
  rate: number;
  send: (row: LiveRow) => Promise<unknown>;
};

/**
 * Gives the car's live data to every viewer. The master takes one: this reads it once, as often as
 * the fastest viewer asks, and only while there is one. A log being collected goes first.
 */
export class Relay {
  /** Set when the master refuses, since something else reads its live data. */
  #refusal: string | null = null;
  readonly #car: Car;
  readonly #viewers = new Map<Viewer, { sentAt: number; sending: boolean }>();
  readonly #latest = new Map<string, { value: number; sequence: number; at: number }>();
  #running = false;

  constructor(car: Car) {
    this.#car = car;
  }

  /** Why nothing comes from a car that records. */
  get problem() {
    return isDownloading() ? "Live data is back once this log is off the car" : this.#refusal;
  }

  /** Sends rows to `viewer` until the function it returns is called. */
  watch(viewer: Viewer) {
    this.#viewers.set(viewer, { sentAt: Date.now(), sending: false });
    if (!this.#running) void this.#run();
    return () => {
      this.#viewers.delete(viewer);
    };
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
        if (this.#car.read().state === "recording" && !isDownloading()) {
          token ??= await this.#start();
          this.#take(await this.#car.master.readLive(token), await this.#car.signals());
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
    if (token) await this.#car.master.stopLive(token).catch(() => {});
  }

  #start() {
    this.#latest.clear();
    return this.#car.master.startLive();
  }

  #take(samples: LiveSample[], signals: Awaited<ReturnType<Car["signals"]>>) {
    const at = Date.now();
    for (const { canId, value, sequence } of samples) {
      const name = signals.get(canId)?.name;
      if (!name || this.#latest.get(name)?.sequence === sequence) continue;
      this.#latest.set(name, { value: physical(canId, value), sequence, at });
    }
  }

  #publish() {
    const now = Date.now();
    for (const [viewer, progress] of this.#viewers) {
      // Reads are never exactly on time: a row due in less than half a read goes now.
      const isDue = now - progress.sentAt >= 1000 / viewer.rate - PAUSE_MS;
      if (!isDue || progress.sending) continue;
      const arrived = [...this.#latest].filter(([, { at }]) => at > progress.sentAt);
      const values = Object.fromEntries(arrived.map(([name, { value }]) => [name, value]));
      progress.sentAt = now;
      progress.sending = true;
      void viewer.send({ at: now, values }).finally(() => {
        progress.sending = false;
      });
    }
  }
}
