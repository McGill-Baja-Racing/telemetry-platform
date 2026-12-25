import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Sql, TransactionSql } from "postgres";
import { sql } from "../db/index.ts";
import type { SignalInfo } from "../master/client.ts";
import {
  decodedUnits,
  firstUtc,
  readSamples,
  type Sample,
  summarize,
} from "../master/log-format.ts";

/** The most rows that TimescaleDB compresses together. */
const COMPRESSED_ROWS = 1_000;
/** The board of a signal that the car has not named. */
export const UNKNOWN_NODE = "unknown";

type StoredSignal = SignalInfo & { canId: number };

/** Such as `unknown_0x0FB`, as migration 0006 named the ones already stored. */
function unknownSignal(canId: number): StoredSignal {
  const hex = canId.toString(16).toUpperCase().padStart(3, "0");
  return { canId, name: `unknown_0x${hex}`, node: UNKNOWN_NODE, units: "raw" };
}

type LogFile = {
  name: string;
  /** The `.utc` companion then the `.bin` log, in one file. */
  path: string;
  /** The size of the companion, 0 without one. */
  utcBytes: number;
  signals: Map<number, SignalInfo>;
  /** What another server knows of the run, for a file that is not the car's own but one rebuilt. */
  run?: RunElsewhere;
};

/** `importedAt` is the only date of a run without GPS time, so it is the same everywhere. */
export type RunElsewhere = { sha256: string; importedAt: Date };

async function sha256Of(path: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

async function idOf(sha256: string) {
  const [run] = await sql<{ id: number }[]>`select id from recordings where sha256 = ${sha256}`;
  return run?.id;
}

/**
 * Imports a log as a recording, unless one with the same content exists. Reads the samples twice:
 * the GPS clock offset must be known before copying the first one.
 */
export async function importRecording(file: LogFile): Promise<{ id: number; isNew: boolean }> {
  const { path, utcBytes } = file;
  const sha256 = file.run?.sha256 ?? (await sha256Of(path));
  const existing = await idOf(sha256);
  if (existing) return { id: existing, isNew: false };

  const samples = () => readSamples(createReadStream(path, { start: utcBytes }));
  const first = utcBytes > 0 ? await firstUtc(createReadStream(path, { end: utcBytes - 1 })) : null;
  const summary = await summarize(samples(), first);
  if (summary.sampleCount === 0) throw new Error(`${file.name} has no samples`);
  const offsetMs = summary.clockOffsetMs ?? 0;

  const imported = await sql.begin(async (tx) => {
    const [added] = await tx<{ id: number }[]>`
      insert into recordings ${tx({
        name: file.name,
        sha256,
        started_at: new Date(offsetMs + summary.firstTimestampMs).toISOString(),
        ended_at: new Date(offsetMs + summary.lastTimestampMs).toISOString(),
        gps_time: summary.clockOffsetMs !== null,
        sample_count: summary.sampleCount,
        imported_at: (file.run?.importedAt ?? new Date()).toISOString(),
      })}
      on conflict (sha256) do nothing
      returning id
    `;
    // The same log was being imported, and that has just ended.
    if (!added) return null;
    const { id } = added;

    const signals = [...summary.canIds].map((canId) => {
      const info = file.signals.get(canId);
      return info
        ? { canId, ...info, units: decodedUnits(canId, info.units) }
        : unknownSignal(canId);
    });
    await storeSignals(tx, signals);

    await copySamples(tx, copyRows(samples(), id, offsetMs), summary.inOrder);
    const [stored] = await tx<{ count: number }[]>`
      select count(*)::int from samples where recording_id = ${id}
    `;
    if (stored.count !== summary.sampleCount) {
      throw new Error(
        `${file.name}: ${stored.count} of ${summary.sampleCount} samples were stored`,
      );
    }
    await writeSeconds(tx, id);
    return id;
  });
  if (imported !== null) return { id: imported, isNew: true };
  return { id: (await idOf(sha256)) as number, isNew: false };
}

/**
 * A CAN ID without a name has no chart. The master's name replaces the one stored; a placeholder
 * never does.
 */
export async function storeSignals(sql: Sql | TransactionSql, signals: StoredSignal[]) {
  if (signals.length === 0) return;
  const rows = signals.map(({ canId, name, node, units }) => ({
    can_id: canId,
    name,
    node,
    units,
  }));
  await sql`
    insert into signals ${sql(rows)}
    on conflict (can_id) do update
    set name = excluded.name, node = excluded.node, units = excluded.units
    where excluded.node <> ${UNKNOWN_NODE}
  `;
}

/**
 * Fills `sample_seconds` from a recording's samples, in the order they are stored: any other makes
 * PostgreSQL sort or hash them all, 3 times slower.
 */
export function writeSeconds(tx: TransactionSql, recordingId: number) {
  return tx`
    insert into sample_seconds (time, recording_id, can_id, min, max, min_first)
    select time_bucket('1 second', time), recording_id, can_id, min(value), max(value),
      first(time, value) <= last(time, value)
    from samples where recording_id = ${recordingId}
    group by recording_id, can_id, 1
    order by recording_id, can_id, 1
  `;
}

/**
 * Stores rows of `copyRows` compressed from the start, rather than after 7 days: a long run imports
 * 7 times faster and its statistics answer at once. TimescaleDB calls this experimental, so the
 * import counts what is stored before it commits. `inOrder` promises that each signal's rows come in
 * time order: a false promise gives charts in the wrong order. Without it TimescaleDB sorts the
 * rows, twice as slowly.
 */
async function copySamples(tx: TransactionSql, rows: AsyncIterable<Buffer>, inOrder: boolean) {
  await tx`
    select set_config('timescaledb.enable_direct_compress_copy', 'on', true),
      set_config('timescaledb.enable_direct_compress_copy_client_sorted', ${String(inOrder)}, true)
  `;
  const copy = await tx`
    copy samples (time, recording_id, can_id, value) from stdin (format binary)
  `.writable();
  await pipeline(Readable.from(rows), copy);
}

const COPY_START = Buffer.from("PGCOPY\n\xff\r\n\0\0\0\0\0\0\0\0\0", "latin1");
const COPY_END = Buffer.from([0xff, 0xff]);
const ROW_BYTES = 40;
/** PostgreSQL counts microseconds from 2000-01-01. */
const POSTGRES_EPOCH_MS = Date.UTC(2000);

/**
 * A recording's rows as a binary `COPY` reads them, each signal's `COMPRESSED_ROWS` at a time: rows
 * are compressed as they come, and a change of signal ends a batch. The text format takes 3 times as
 * long.
 */
async function* copyRows(
  batches: AsyncIterable<Sample[]>,
  recordingId: number,
  offsetMs: number,
): AsyncGenerator<Buffer> {
  yield COPY_START;
  const waiting = new Map<number, { rows: Buffer; end: number }>();
  for await (const samples of batches) {
    for (const { canId, value, timestampMs } of samples) {
      let signal = waiting.get(canId);
      if (!signal) {
        signal = { rows: Buffer.allocUnsafe(COMPRESSED_ROWS * ROW_BYTES), end: 0 };
        waiting.set(canId, signal);
      }
      const { rows, end } = signal;
      const microseconds = (offsetMs + timestampMs - POSTGRES_EPOCH_MS) * 1000;
      // The number of columns, then the size of each one and its value.
      rows.writeInt16BE(4, end);
      rows.writeInt32BE(8, end + 2);
      rows.writeInt32BE(Math.floor(microseconds / 2 ** 32), end + 6);
      rows.writeUInt32BE(microseconds >>> 0, end + 10);
      rows.writeInt32BE(4, end + 14);
      rows.writeInt32BE(recordingId, end + 18);
      rows.writeInt32BE(2, end + 22);
      rows.writeInt16BE(canId, end + 26);
      rows.writeInt32BE(8, end + 28);
      rows.writeDoubleBE(value, end + 32);
      signal.end += ROW_BYTES;
      if (signal.end === rows.length) {
        waiting.delete(canId);
        yield rows;
      }
    }
  }
  for (const { rows, end } of waiting.values()) yield rows.subarray(0, end);
  yield COPY_END;
}
