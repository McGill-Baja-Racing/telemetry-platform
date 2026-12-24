import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { record } from "./test-logs.ts";

const LEASE_MS = 10_000;
/** A node is offline this long after its last sample. */
const OFFLINE_MS = 3_000;
const CHUNK_BYTES = 16_384;
const bootedAt = performance.now();
const masterClock = () => Math.floor(performance.now() - bootedAt);

type FakeSignal = { id: number; name: string; node: string; units: string; hz: number };

/** The signals of `live_data.c`, with the rates the car really sends them at. */
const signals: FakeSignal[] = [
  { id: 0x0b1, name: "front_brake_pressure", node: "brake_node_1", units: "psi", hz: 100 },
  { id: 0x0b2, name: "rear_brake_pressure", node: "brake_node_1", units: "psi", hz: 100 },
  { id: 0x0b3, name: "mpu_accel_x", node: "mpu_node_3", units: "mg", hz: 100 },
  { id: 0x0b4, name: "mpu_accel_y", node: "mpu_node_3", units: "mg", hz: 100 },
  { id: 0x0b5, name: "mpu_accel_z", node: "mpu_node_3", units: "mg", hz: 100 },
  { id: 0x0b6, name: "mpu_gyro_x", node: "mpu_node_3", units: "mdps", hz: 100 },
  { id: 0x0b7, name: "mpu_gyro_y", node: "mpu_node_3", units: "mdps", hz: 100 },
  { id: 0x0b8, name: "mpu_gyro_z", node: "mpu_node_3", units: "mdps", hz: 100 },
  { id: 0x0b9, name: "bearing_rpm", node: "encoder_node_4", units: "rpm", hz: 50 },
  { id: 0x0ba, name: "generic_adc_voltage", node: "adc_node_6", units: "mV", hz: 0 },
  { id: 0x0bb, name: "engine_rpm", node: "engine_node_5", units: "rpm", hz: 100 },
  { id: 0x0bc, name: "engine_spark", node: "engine_node_5", units: "event", hz: 25 },
  { id: 0x0bd, name: "front_lin_pot_1", node: "front_shock_node_7", units: "mm", hz: 100 },
  { id: 0x0be, name: "front_lin_pot_2", node: "front_shock_node_7", units: "mm", hz: 100 },
  { id: 0x0bf, name: "rear_lin_pot_1", node: "rear_shock_node_8", units: "mm", hz: 100 },
  { id: 0x0c9, name: "rear_lin_pot_2", node: "rear_shock_node_8", units: "mm", hz: 100 },
  { id: 0x700, name: "gps_speed", node: "master_gps", units: "km/h_x100", hz: 5 },
  { id: 0x701, name: "gps_latitude", node: "master_gps", units: "deg_e7", hz: 5 },
  { id: 0x702, name: "gps_longitude", node: "master_gps", units: "deg_e7", hz: 5 },
  { id: 0x703, name: "engine_rpm_aim", node: "aim_evo4s", units: "rpm", hz: 20 },
];

/** Where each signal's made-up values lie, as the integers the car sends. */
const shapes: Record<string, [middle: number, swing: number]> = {
  psi: [350, 340],
  mg: [0, 900],
  mdps: [0, 90_000],
  rpm: [2700, 900],
  mm: [95, 60],
  event: [1, 0],
};

const METRES_PER_DEGREE = 111_195;
const CENTRE = { lat: 45.4, lon: -73.94 };
const eastPerDegree = METRES_PER_DEGREE * Math.cos((CENTRE.lat * Math.PI) / 180);

/** A point of the circuit the car laps, for a start line. */
export const startLine = placeAt(0, 1);

/** Where the car is, in degrees: a bent circle of about 400 m, no lap taking quite the same time. */
function placeAt(ms: number, lapSeconds: number) {
  const laps = ms / 1000 / lapSeconds;
  const angle = 2 * Math.PI * (laps + 0.04 * Math.sin(laps * 2.3));
  const radius = 60 + 8 * Math.cos(3 * angle);
  return {
    lat: CENTRE.lat + (radius * Math.sin(angle)) / METRES_PER_DEGREE,
    lon: CENTRE.lon + (radius * Math.cos(angle)) / eastPerDegree,
  };
}

/** In km/h, between two places the car was at 0.1 s apart. */
function speedBetween([from, to]: ReturnType<typeof placeAt>[]) {
  const north = (to.lat - from.lat) * METRES_PER_DEGREE;
  return (Math.hypot(north, (to.lon - from.lon) * eastPerDegree) / 0.1) * 3.6;
}

/**
 * A car for tests: the answers of `web_server.c`, one request at a time as its single task gives
 * them, even to a client that has left. A recording started here leaves a log in `logs`, on the
 * same clock as its live samples; one that was `running` from the start leaves an empty file.
 */
export class FakeMaster {
  logger: "idle" | "running" | "stopping" = "idle";
  file = "none";
  /** The `.bin` files and their `.utc` companions, by name. */
  logs = new Map<string, Buffer>();
  gpsWaitMs = 0;
  bytesPerSecond = Number.POSITIVE_INFINITY;
  /** Nodes that stopped sending, such as `engine_node_5`, and when on the car's clock. */
  silent = new Map<string, number>();
  /** Someone has the car's own live page open. */
  hasOtherViewer = false;
  /** How long the car takes to go round its circuit, about 400 m. */
  lapSeconds = 40;
  /** When it stands still, on the car's clock. */
  #parked: { fromMs: number; toMs: number }[] = [];
  /** What was asked, such as "GET /api/status", in the order it was answered. */
  requests: string[] = [];
  /** How many times live data was given to a viewer. */
  leases = 0;

  #server = createServer((request, response) => {
    this.#task = this.#task.then(() => this.#answer(request, response)).catch(() => {});
  });
  #task: Promise<unknown> = Promise.resolve();
  #startedMs = 0;
  #lease: { token: string; startedMs: number; expiresAt: number } | null = null;

  async listen(port = 0) {
    this.#server.listen(port, "127.0.0.1");
    await once(this.#server, "listening");
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  /** Out of Wi-Fi range. `listen` on the same port brings it back. */
  async disconnect() {
    this.#server.close();
    this.#server.closeAllConnections();
    await once(this.#server, "close");
  }

  /** Cuts a node off, or a sensor that is not a node: `aim_evo4s`. */
  silence(node: string) {
    this.silent.set(node, masterClock());
  }

  /** Stops on the circuit for a while, from now on or once it has done the stop before. */
  park(seconds: number) {
    const fromMs = Math.max(masterClock(), this.#parked.at(-1)?.toMs ?? 0);
    this.#parked.push({ fromMs, toMs: fromMs + seconds * 1000 });
  }

  /** Where the car is at `ms` on its clock. */
  #placeAt(ms: number) {
    const stoppedMs = this.#parked
      .filter(({ fromMs }) => fromMs < ms)
      .reduce((sum, { fromMs, toMs }) => sum + Math.min(ms, toMs) - fromMs, 0);
    return placeAt(ms - stoppedMs, this.lapSeconds);
  }

  get hasViewer() {
    return this.#lease !== null && performance.now() < this.#lease.expiresAt;
  }

  async #answer(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://master");
    const route = `${request.method} ${url.pathname}`;
    this.requests.push(route);
    const answer = this.#routes[route];
    if (answer) return answer(url.searchParams, response);
    fail(response, 404, "Nothing matches the given URI");
  }

  #routes: Record<string, (query: URLSearchParams, response: ServerResponse) => unknown> = {
    "GET /api/status": (_, response) => json(response, this.#status()),
    "GET /api/health": (_, response) =>
      response.writeHead(200, { "content-type": "text/plain" }).end(this.#problems()),
    "POST /api/logging/start": (query, response) => this.#start(query.get("name"), response),
    "POST /api/logging/stop": (_, response) => this.#stop(response),
    "GET /api/logs": (_, response) => json(response, this.#listLogs()),
    "POST /api/logs/rename": (query, response) =>
      this.#rename(query.get("name") ?? "", query.get("new_name") ?? "", response),
    "GET /api/logs/download": (query, response) =>
      this.#download(
        `${query.get("name")}${query.get("format") === "utc" ? ".utc" : ""}`,
        response,
      ),
    "GET /api/live/signals": (_, response) =>
      json(
        response,
        signals.map(({ id, name, node, units, hz }) => ({
          can_id: id,
          can_id_hex: `0x${id.toString(16).toUpperCase().padStart(3, "0")}`,
          signal: name,
          node,
          units,
          native_rate_hz: hz,
        })),
      ),
    "POST /api/live/start": (_, response) => this.#startLive(response),
    "GET /api/live/samples": (query, response) => this.#samples(query.get("token"), response),
    "POST /api/live/stop": (query, response) => {
      if (query.get("token") !== this.#lease?.token)
        return fail(response, 403, "Invalid live viewer token");
      this.#lease = null;
      json(response, { live_enabled: false });
    },
  };

  #nodeState(id: string) {
    if (id === "6") return "disabled";
    if (this.logger !== "running") return "off";
    return this.#offline().some((node) => node.endsWith(`_${id}`)) ? "offline" : "active";
  }

  #offline() {
    const isOffline = (ms: number) => masterClock() - ms > OFFLINE_MS;
    return [...this.silent].filter(([, ms]) => isOffline(ms)).map(([node]) => node);
  }

  /** What a signal reads at `ms` on the car's clock. */
  #valueAt({ id, name, units }: FakeSignal, ms: number) {
    if (name === "gps_speed") {
      return Math.round(speedBetween([ms - 50, ms + 50].map((at) => this.#placeAt(at))) * 100);
    }
    if (name === "gps_latitude") return Math.round(this.#placeAt(ms).lat * 1e7);
    if (name === "gps_longitude") return Math.round(this.#placeAt(ms).lon * 1e7);
    const [middle, swing] = shapes[units];
    return Math.round(middle + swing * Math.sin(ms / 1500 + id));
  }

  /** The times of the samples of `signal` recorded up to `endMs`, the same in the log and live. */
  #times({ node, hz }: FakeSignal, endMs: number) {
    const lastMs = Math.min(endMs, this.silent.get(node) ?? endMs);
    const count = Math.floor(((lastMs - this.#startedMs) * hz) / 1000) + 1;
    const at = (i: number) => this.#startedMs + Math.round((i * 1000) / hz);
    return { count: hz > 0 ? Math.max(count, 0) : 0, at };
  }

  #status() {
    const nodes = ["1", "3", "4", "5", "6", "7", "8"].map((id) => [id, this.#nodeState(id)]);
    return {
      logger_state: this.logger,
      current_file: this.file,
      can_drops: 3,
      log_drops: 0,
      can_rx_errors: 0,
      can_tx_errors: 0,
      can_errors_available: true,
      live_enabled: this.hasViewer,
      nodes: Object.fromEntries(nodes),
      aim: {
        state: this.silent.has("aim_evo4s") ? "stale" : "receiving",
        last_frame_age_ms: 12,
        valid_frames: 5120,
        malformed_frames: 0,
        counter_discontinuities: 0,
      },
    };
  }

  #problems() {
    const nodes = this.#offline().filter((node) => node.includes("_node_"));
    return nodes.map((node) => `critical: ${node}: not responding\n`).join("");
  }

  async #start(name: string | null, response: ServerResponse) {
    if (this.logger !== "idle") {
      return fail(response, 409, "Command is not valid in the current logger state");
    }
    if (name && this.logs.has(name)) {
      return fail(response, 409, "A log with this filename already exists");
    }
    if (!name) await sleep(this.gpsWaitMs);
    const second = new Date().toISOString().slice(0, 19);
    this.file = name ?? `log_${second.replace("T", "_").replaceAll(":", "-")}.bin`;
    this.logger = "running";
    this.#startedMs = masterClock();
    json(response, this.#status());
  }

  #stop(response: ServerResponse) {
    if (this.logger !== "running") {
      return fail(response, 409, "Command is not valid in the current logger state");
    }
    this.#lease = null;
    this.logger = "stopping";
    const log = this.#recorded(masterClock());
    setTimeout(() => {
      this.logger = "idle";
      if (!this.logs.has(this.file)) this.logs.set(this.file, log);
    }, 200);
    json(response, this.#status());
  }

  /** The records of the recording that ends at `endMs`. */
  #recorded(endMs: number) {
    const startMs = this.#startedMs;
    if (startMs === 0) return Buffer.alloc(0);
    const records = signals.flatMap((signal) => {
      const { count, at } = this.#times(signal, endMs);
      return Array.from({ length: count }, (_, i) =>
        record(signal.id, at(i), this.#valueAt(signal, at(i))),
      );
    });
    return Buffer.concat(records);
  }

  #listLogs() {
    return [...this.logs]
      .filter(([name]) => name.endsWith(".bin") && !(this.logger !== "idle" && name === this.file))
      .map(([name, bytes]) => ({ name, size_bytes: bytes.length }))
      .sort((a, b) => (a.name < b.name ? 1 : -1));
  }

  #rename(from: string, to: string, response: ServerResponse) {
    const log = this.logs.get(from);
    const companion = this.logs.get(`${from}.utc`);
    if (this.logger !== "idle" && from === this.file) {
      return fail(response, 409, "The active log cannot be renamed");
    }
    if (!log) return fail(response, 404, "Log file not found");
    if (this.logs.has(to)) return fail(response, 409, "A log with the new filename already exists");
    this.logs.delete(from);
    this.logs.set(to, log);
    if (companion) {
      this.logs.delete(`${from}.utc`);
      this.logs.set(`${to}.utc`, companion);
    }
    if (this.file === from) this.file = to;
    json(response, { name: to });
  }

  async #download(file: string, response: ServerResponse) {
    const bytes = this.logs.get(file);
    if (!bytes) return fail(response, 404, "Log file not found");
    response.writeHead(200, { "content-type": "application/octet-stream" });
    for (let at = 0; at < bytes.length && !response.destroyed; at += CHUNK_BYTES) {
      response.write(bytes.subarray(at, at + CHUNK_BYTES));
      await sleep((CHUNK_BYTES / this.bytesPerSecond) * 1000);
    }
    response.end();
  }

  #startLive(response: ServerResponse) {
    if (this.logger !== "running") {
      return fail(response, 409, "Live data is available only while recording");
    }
    if (this.hasViewer || this.hasOtherViewer)
      return fail(response, 503, "Another live viewer is active");
    this.leases++;
    const token = this.leases.toString(16).padStart(8, "0");
    const expiresAt = performance.now() + LEASE_MS;
    this.#lease = { token, startedMs: masterClock(), expiresAt };
    json(response, { token, lease_seconds: LEASE_MS / 1000 });
  }

  #samples(token: string | null, response: ServerResponse) {
    if (!this.hasViewer || !this.#lease) return fail(response, 409, "Live data is disabled");
    if (token !== this.#lease.token) return fail(response, 403, "Invalid live viewer token");
    const now = masterClock();
    this.#lease.expiresAt = performance.now() + LEASE_MS;
    const samples = signals.flatMap((signal) => {
      const { count, at } = this.#times(signal, now);
      // Those from before live started were not kept for it.
      const sequence = count - this.#times(signal, this.#lease?.startedMs ?? 0).count;
      if (sequence <= 0) return [];
      const timestamp_ms = at(count - 1);
      const value = this.#valueAt(signal, timestamp_ms);
      return [{ can_id: signal.id, value, timestamp_ms, sequence, stale: false }];
    });
    json(response, { samples });
  }
}

function json(response: ServerResponse, body: unknown, status = 200) {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}

function fail(response: ServerResponse, status: number, error: string) {
  json(response, { error }, status);
}
