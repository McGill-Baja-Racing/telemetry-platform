import { z } from "zod";
import { RECORD_BYTES } from "./log-format.ts";

const REQUEST_TIMEOUT_MS = 5_000;
/** A start waits up to 3 s for the GPS time that names the log. */
const COMMAND_TIMEOUT_MS = 10_000;

const logsSchema = z.array(z.object({ name: z.string(), size_bytes: z.number() }));
const signalsSchema = z.array(
  z.object({ can_id: z.number(), signal: z.string(), node: z.string(), units: z.string() }),
);
const statusSchema = z
  .object({
    logger_state: z.enum(["idle", "running", "stopping"]),
    current_file: z.string(),
    can_drops: z.number(),
    log_drops: z.number(),
    can_rx_errors: z.number(),
    can_tx_errors: z.number(),
    can_errors_available: z.boolean(),
    nodes: z.record(z.string(), z.string()),
    aim: z.object({ state: z.string() }),
  })
  .transform((status) => ({
    logger: status.logger_state,
    /** The log being recorded, or the last one since the car powered on. */
    file: status.current_file === "none" ? null : status.current_file,
    canDrops: status.can_drops,
    logDrops: status.log_drops,
    canErrors: status.can_errors_available
      ? { receive: status.can_rx_errors, transmit: status.can_tx_errors }
      : null,
    /** `active`, `waiting`, `offline`, `disabled`, or `off` while not recording, by node id. */
    nodes: status.nodes,
    /** `receiving`, `waiting` or `stale`. */
    aim: status.aim.state,
  }));
const leaseSchema = z.object({ token: z.string() });
const samplesSchema = z.object({
  samples: z.array(
    z.object({
      can_id: z.number(),
      value: z.number(),
      timestamp_ms: z.number(),
      sequence: z.number(),
      stale: z.boolean(),
    }),
  ),
});
const errorSchema = z.object({ error: z.string() });

export type MasterLog = { name: string; sizeBytes: number; sampleCount: number };

export type SignalInfo = { name: string; node: string; units: string };

export type MasterStatus = z.infer<typeof statusSchema>;

/**
 * The latest value of a signal, as logged. `timestampMs` is on the car's clock, as in the log, and
 * `stale` says it is over 500 ms old. `sequence` counts its samples since live started.
 */
export type LiveSample = {
  canId: number;
  value: number;
  timestampMs: number;
  sequence: number;
  stale: boolean;
};

/** The car answered with an error: `status` is its HTTP status, `message` what it said. */
export class MasterError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "MasterError";
    this.status = status;
  }
}

const command = () => ({ method: "POST", signal: AbortSignal.timeout(COMMAND_TIMEOUT_MS) });

/** The API is defined in ESP32DataLogger, `master-node/src/web/web_server.c`. */
export class Master {
  readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  /** The log being recorded only shows up after Stop. */
  async listLogs(): Promise<MasterLog[]> {
    const logs = await this.read(logsSchema, "/api/logs");
    return logs.map((log) => ({
      name: log.name,
      sizeBytes: log.size_bytes,
      sampleCount: Math.floor(log.size_bytes / RECORD_BYTES),
    }));
  }

  async signals(): Promise<Map<number, SignalInfo>> {
    const signals = await this.read(signalsSchema, "/api/live/signals");
    return new Map(
      signals.map(({ can_id, signal, node, units }) => [can_id, { name: signal, node, units }]),
    );
  }

  status(): Promise<MasterStatus> {
    return this.read(statusSchema, "/api/status");
  }

  /** What is wrong right now, one line per node, such as "critical: engine_node_5: not responding". */
  async problems(): Promise<string[]> {
    const response = await this.request("/api/health");
    return (await response.text()).split("\n").filter((line) => line !== "");
  }

  /** Without a name, the log is named after the GPS time, or numbered without a fix. */
  startLogging(name?: string): Promise<MasterStatus> {
    const query = name ? `?${new URLSearchParams({ name })}` : "";
    return this.read(statusSchema, `/api/logging/start${query}`, command());
  }

  stopLogging(): Promise<MasterStatus> {
    return this.read(statusSchema, "/api/logging/stop", command());
  }

  async renameLog(name: string, newName: string) {
    const query = new URLSearchParams({ name, new_name: newName });
    await this.request(`/api/logs/rename?${query}`, command());
  }

  /** The token of the only viewer the master takes, until `stopLive` or 10 s without `readLive`. */
  async startLive(): Promise<string> {
    return (await this.read(leaseSchema, "/api/live/start", { method: "POST" })).token;
  }

  async readLive(token: string): Promise<LiveSample[]> {
    const { samples } = await this.read(samplesSchema, `/api/live/samples?token=${token}`);
    return samples.map(({ can_id, timestamp_ms, ...sample }) => ({
      canId: can_id,
      timestampMs: timestamp_ms,
      ...sample,
    }));
  }

  async stopLive(token: string) {
    await this.request(`/api/live/stop?token=${token}`, { method: "POST" });
  }

  /**
   * `bin` is the file as recorded, `utc` its companion with the GPS time of each sample. The master
   * answers 404 for a `.utc` that does not exist, and 400 when its firmware predates `utc`.
   */
  async download(
    name: string,
    format: "bin" | "utc",
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>> {
    const query = new URLSearchParams({ name, format });
    const response = await this.request(`/api/logs/download?${query}`, { signal });
    if (!response.body) throw new Error(`The master sent no data for ${name}`);
    return response.body;
  }

  private async read<T extends z.ZodType>(schema: T, path: string, init?: RequestInit) {
    const response = await this.request(path, init);
    return schema.parse(await response.json());
  }

  private async request(path: string, init?: RequestInit): Promise<Response> {
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const response = await fetch(new URL(path, this.url), { signal, ...init });
    if (response.ok) return response;

    const body = errorSchema.safeParse(await response.json().catch(() => null));
    throw new MasterError(response.status, body.success ? body.data.error : response.statusText);
  }
}
