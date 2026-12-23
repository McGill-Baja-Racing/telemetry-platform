/**
 * How fast a long run is stored and shown: `pnpm bench 20` for 20 million samples, 5 by default.
 * It fills the CAN bus with 20 signals, in a database made for it and dropped at the end.
 */
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import postgres from "postgres";
import { app } from "./app.ts";
import { sql } from "./db/index.ts";
import { prepare } from "./db/test-database.ts";
import { env } from "./env.ts";
import { RECORD_BYTES } from "./master/log-format.ts";
import { importRecording } from "./recordings/import.ts";

const MILLION = 1_000_000;
const SIGNALS = 20;
/** About what a CAN bus at 1 Mbit/s carries. */
const SAMPLES_PER_SECOND = 8_000;
const RECORDS_PER_WRITE = 100_000;

const millions = Number(process.argv[2] ?? 5);
const count = millions * MILLION;
const signals = new Map(
  Array.from({ length: SIGNALS }, (_, i) => [
    i + 1,
    { name: `bench_${i + 1}`, node: "bench", units: "raw" },
  ]),
);

/** A log of `count` samples, each signal a slow wave with some noise. */
function* logBytes() {
  for (let first = 0; first < count; first += RECORDS_PER_WRITE) {
    const records = Math.min(RECORDS_PER_WRITE, count - first);
    const bytes = Buffer.alloc(records * RECORD_BYTES);
    for (let i = 0; i < records; i++) {
      const index = first + i;
      const value = Math.sin(index / 1e6) * 1000 + (index % 17);
      bytes.writeUInt32LE((index % SIGNALS) + 1, i * RECORD_BYTES);
      bytes.writeInt32LE(Math.round(value), i * RECORD_BYTES + 8);
      bytes.writeUInt32LE(1000 + (index / SAMPLES_PER_SECOND) * 1000, i * RECORD_BYTES + 12);
    }
    yield bytes;
  }
}

async function timed<T>(label: string, work: () => Promise<T>) {
  const start = performance.now();
  const result = await work();
  const seconds = (performance.now() - start) / 1000;
  console.log(`${label.padEnd(24)}${seconds.toFixed(2).padStart(8)} s`);
  return result;
}

async function get(path: string) {
  const response = await app.request(path);
  if (!response.ok) throw new Error(`${path}: ${await response.text()}`);
  await response.arrayBuffer();
}

async function run(folder: string) {
  const path = join(folder, "bench.bin");
  await pipeline(Readable.from(logBytes()), createWriteStream(path));
  console.log(`${millions} M samples, ${SIGNALS} signals`);

  const { id } = await timed("Import", () =>
    importRecording({ name: "bench.bin", path, utcBytes: 0, signals }),
  );
  const seconds = count / SAMPLES_PER_SECOND;
  const samples = `/api/recordings/${id}/samples?signals=bench_1,bench_2,bench_3,bench_4&points=1600`;
  await timed("Whole run, 4 signals", () => get(samples));
  await timed("10 minutes of it", () => get(`${samples}&from=60&to=${Math.min(660, seconds)}`));
  await timed("10 seconds of it", () => get(`${samples}&from=60&to=70`));
  await timed("Run page", () => get(`/api/recordings/${id}`));
  await timed("Statistics", () => get(`/api/recordings/${id}/stats?signals=bench_1,bench_2`));
}

await prepare(env.DATABASE_URL);
const folder = await mkdtemp(join(tmpdir(), "bench-"));
try {
  await run(folder);
} finally {
  await rm(folder, { recursive: true });
  await sql.end();
  const url = new URL(env.DATABASE_URL);
  const name = url.pathname.slice(1);
  url.pathname = "/postgres";
  const server = postgres(url.href);
  await server`drop database ${server(name)}`;
  await server.end();
}
