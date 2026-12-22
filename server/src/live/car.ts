import { interruptDownload, isDownloading, renameLog } from "../collector/collector.ts";
import { type Master, MasterError, type MasterStatus, type SignalInfo } from "../master/client.ts";
import { decodedUnits, decodedValue } from "../master/log-format.ts";
import { divisorOf, unitsOf } from "../recordings/units.ts";

const READ_INTERVAL_MS = 2_000;
/** Longer than one answer lost, or late behind another request: the master takes one at a time. */
const SILENT_MS = 6_000;
/** A car that was recording is probably driving out of range, and expected back. */
const LOST_MS = 60_000;

type CarState =
  | "recording"
  | "starting"
  | "stopping"
  | "idle"
  | "reconnecting"
  | "offline"
  /** Its logs are coming, but it has not said yet whether it records. */
  | "connected";

/** What the car says of itself, read only while someone asks, and the commands sent to it. */
export class Car {
  readonly master: Master;
  #status: MasterStatus | null = null;
  #problems: string[] = [];
  #signals: Promise<Map<number, SignalInfo>> | null = null;
  #command: "starting" | "stopping" | null = null;
  #reading = false;
  #readAt = Number.NEGATIVE_INFINITY;
  #heardAt = Number.NEGATIVE_INFINITY;
  /** When a recording was seen to start; null for one that was already running. */
  #recordingSince: number | null = null;

  constructor(master: Master) {
    this.master = master;
  }

  get state(): CarState {
    if (this.#command) return this.#command;
    const silentMs = performance.now() - this.#heardAt;
    if (silentMs > LOST_MS) return "offline";
    if (!this.#status) return "connected";
    const { logger } = this.#status;
    if (silentMs > SILENT_MS) return logger === "running" ? "reconnecting" : "offline";
    return logger === "running" ? "recording" : logger;
  }

  /** The car as last heard, at once. Asking also reads it again, for the next time. */
  read() {
    if (isDownloading()) this.#heardAt = performance.now();
    void this.#refresh();
    const now = performance.now();
    const seconds = (since: number) => Math.round((now - since) / 1000);
    return {
      state: this.state,
      silentSeconds: Number.isFinite(this.#heardAt) ? seconds(this.#heardAt) : null,
      recordingSeconds: this.#recordingSince === null ? null : seconds(this.#recordingSince),
      status: this.#status,
      problems: this.#problems,
    };
  }

  /** The signals the car sends, by CAN ID, in the units of `physical`. */
  signals() {
    this.#signals ??= this.master.signals().then(
      (signals) =>
        new Map(
          [...signals].map(([canId, signal]) => {
            const units = unitsOf(canId, decodedUnits(canId, signal.units));
            return [canId, { ...signal, units }];
          }),
        ),
    );
    this.#signals.catch(() => {
      this.#signals = null;
    });
    return this.#signals;
  }

  start(name?: string) {
    return this.#run("starting", () => this.master.startLogging(name));
  }

  stop() {
    return this.#run("stopping", () => this.master.stopLogging());
  }

  async rename(name: string, newName: string) {
    if (isDownloading()) throw new MasterError(409, "Logs are coming off the car: try again after");
    await renameLog(this.master, name, newName);
    this.#readAt = Number.NEGATIVE_INFINITY;
  }

  async #run(command: "starting" | "stopping", send: () => Promise<MasterStatus>) {
    this.#command = command;
    interruptDownload();
    try {
      this.#hear(await send());
    } finally {
      this.#command = null;
      // Without an answer, only the car knows whether it followed: ask it now.
      this.#readAt = Number.NEGATIVE_INFINITY;
    }
  }

  async #refresh() {
    const isRecent = performance.now() - this.#readAt < READ_INTERVAL_MS;
    if (isRecent || this.#reading || this.#command || isDownloading()) return;
    this.#reading = true;
    try {
      this.#hear(await this.master.status());
      this.#problems = await this.master.problems();
    } catch {
      // `state` tells its silence.
    } finally {
      this.#reading = false;
      this.#readAt = performance.now();
    }
  }

  #hear(status: MasterStatus) {
    const now = performance.now();
    const wasSilent = now - this.#heardAt > SILENT_MS;
    // The car may have been given a new firmware, with other signals.
    if (wasSilent) this.#signals = null;
    if (status.logger !== "running") this.#recordingSince = null;
    else if (status.file !== this.#status?.file) this.#recordingSince = wasSilent ? null : now;
    this.#status = status;
    this.#heardAt = now;
  }
}

/** A value as the car sends it, in the units `Car.signals` gives. */
export function physical(canId: number, value: number) {
  return decodedValue(canId, value) / divisorOf(canId);
}
