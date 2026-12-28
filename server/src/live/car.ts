import { interruptDownload, isDownloading, renameLog } from "../collector/collector.ts";
import { type Master, MasterError, type MasterStatus, type SignalInfo } from "../master/client.ts";
import { decodedUnits, decodedValue } from "../master/log-format.ts";
import { divisorOf, unitsOf } from "../recordings/units.ts";

const READ_INTERVAL_MS = 2_000;
/** Longer than one answer lost, or late behind another request: the master takes one at a time. */
const SILENT_MS = 6_000;
/**
 * A car that was recording is probably driving out of range, and expected back: a lap is minutes.
 */
const LOST_MS = 600_000;
/** The nodes take a moment to send once a recording starts. */
const SETTLING_MS = 5_000;

type CarState =
  "recording" | "starting" | "stopping" | "idle" | "reconnecting" | "offline" | "connected";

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
  /** Null for a recording that was already running. */
  #recordingSince: number | null = null;
  #clock: { file: string | null; carMs: number; at: number } | null = null;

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

  get clockAgeMs() {
    const clock = this.#clock;
    if (!clock || clock.file !== this.#status?.file) return Number.POSITIVE_INFINITY;
    return performance.now() - clock.at;
  }

  get needsClock() {
    return this.#isLogging && this.clockAgeMs === Number.POSITIVE_INFINITY;
  }

  get log() {
    return { file: this.#status?.file ?? null, seenStart: this.#recordingSince !== null };
  }

  async readLive(token: string) {
    const samples = await this.master.readLive(token);
    // The nodes follow the master's clock, so the latest sample that is not old is now.
    const fresh = samples.filter(({ stale }) => !stale).map(({ timestampMs }) => timestampMs);
    if (fresh.length > 0) {
      const { file } = this.log;
      this.#clock = { file, carMs: Math.max(...fresh), at: performance.now() };
    }
    return samples;
  }

  /**
   * The car's clock at `time`, from `performance.now`, or null before it told it in this recording.
   */
  clockAt(time: number) {
    const clock = this.#clock;
    if (!clock || clock.file !== this.log.file) return null;
    return Math.round(clock.carMs + time - clock.at);
  }

  moment(time: number) {
    const file = this.#status?.file;
    if (!file || !this.#isLogging) throw new MasterError(409, "The car is not recording");
    const carMs = this.clockAt(time);
    if (carMs === null) throw new MasterError(504, "Nothing was marked: the car did not answer");
    return { log: file, carMs };
  }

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
    if (isDownloading())
      throw new MasterError(409, "Logs are coming off the car: try again when they are done");
    await renameLog(this.master, name, newName);
    // Without an answer, only the car knows whether it followed: ask it now.
    this.#readAt = Number.NEGATIVE_INFINITY;
  }

  get #isLogging() {
    return this.#status !== null && this.#status.logger !== "idle";
  }

  async #run(command: "starting" | "stopping", send: () => Promise<MasterStatus>) {
    this.#command = command;
    interruptDownload();
    try {
      this.#hear(await send());
      // `state` tells its silence.
    } finally {
      this.#command = null;
      this.#readAt = Number.NEGATIVE_INFINITY;
    }
  }

  async #refresh() {
    const isRecent = performance.now() - this.#readAt < READ_INTERVAL_MS;
    if (isRecent || this.#reading || this.#command || isDownloading()) return;
    this.#reading = true;
    try {
      this.#hear(await this.master.status());
      this.#problems = [...(await this.master.problems()), ...(await this.#silences())];
    } catch {
    } finally {
      this.#reading = false;
      this.#readAt = performance.now();
    }
  }

  async #silences() {
    const status = this.#status;
    const settling = performance.now() - (this.#recordingSince ?? Number.NEGATIVE_INFINITY);
    if (status?.logger !== "running" || settling < SETTLING_MS) return [];
    const names = [...(await this.signals()).values()].map(({ node }) => node);
    const waiting = Object.keys(status.nodes)
      .filter((id) => status.nodes[id] === "waiting")
      .flatMap((id) => names.find((name) => name.endsWith(`_node_${id}`)) ?? []);
    return [
      ...waiting.map((node) => `critical: ${node}: sends no data`),
      ...(status.aim === "stale" ? ["critical: aim_evo4s: not responding"] : []),
    ];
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
