/**
 * A run goes from one server to another as a log rebuilt from its samples, since neither keeps the
 * car's own file. It is written as the car writes them, and imported by the same code. Its records
 * come as the samples are stored, by signal then time, which compresses well: 17 MB for the longest
 * run so far, where the car's file has 324 MB.
 */
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { rename, rm, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { constants, createZstdCompress, createZstdDecompress } from "node:zlib";
import { sql } from "../db/index.ts";
import type { recordings } from "../db/schema.ts";
import type { SignalInfo } from "../master/client.ts";
import { RECORD_BYTES, UTC_BYTES, writeRecord } from "../master/log-format.ts";
import { importRecording, type RunElsewhere } from "./import.ts";
import { transitFile } from "./transit.ts";

type Run = Pick<
  typeof recordings.$inferSelect,
  "id" | "name" | "sha256" | "gpsTime" | "sampleCount"
>;

/** A row of the binary `COPY` below: 3 columns, each after its size. */
const ROW_BYTES = 32;
const BATCH_RECORDS = 8192;
/** PostgreSQL counts microseconds from 2000-01-01. */
const POSTGRES_EPOCH_MS = Date.UTC(2000);

/** The compressed log of a run, in a file that stays a day. Takes 0.2 s per million samples. */
export async function rebuiltLog(run: Run) {
  const path = await transitFile(`${run.sha256}.log`);
  if (await stat(path).catch(() => null)) return path;
  const [{ startMs }] = await sql<{ startMs: number }[]>`
    select date_part('epoch', min(time)) * 1000 as "startMs"
    from sample_seconds where recording_id = ${run.id}
  `;
  const rows = await sql`
    copy (
      select can_id, time, value from samples where recording_id = ${sql.unsafe(String(run.id))}
      order by can_id, time
    ) to stdout (format binary)
  `.readable();
  const making = await transitFile(randomUUID());
  // The checksum tells a log put together from pieces that do not match.
  const compress = createZstdCompress({ params: { [constants.ZSTD_c_checksumFlag]: 1 } });
  // A record at 0 ms would be skipped.
  const powerOnMs = run.gpsTime ? startMs - 1 : 0;
  await pipeline(rows, (rows) => logOf(run, rows, powerOnMs), compress, createWriteStream(making));
  await rename(making, path);
  return path;
}

/** The `.utc` companion, with the GPS time of the first record or 0, then the records. */
async function* logOf(run: Run, rows: AsyncIterable<Buffer>, powerOnMs: number) {
  let count = 0;
  let records = Buffer.alloc(BATCH_RECORDS * RECORD_BYTES);
  for await (const message of rows) {
    // Each row is a message of its own, but for a header before the first and an end after the last.
    if (message.length < ROW_BYTES) continue;
    const row = message.subarray(-ROW_BYTES);
    const microseconds = row.readInt32BE(12) * 2 ** 32 + row.readUInt32BE(16);
    const timeMs = POSTGRES_EPOCH_MS + microseconds / 1000;
    if (count === 0) {
      const utc = Buffer.alloc(UTC_BYTES);
      if (run.gpsTime) utc.writeBigInt64LE(BigInt(timeMs));
      yield utc;
    }
    writeRecord(records, (count % BATCH_RECORDS) * RECORD_BYTES, {
      canId: row.readInt16BE(6),
      timestampMs: timeMs - powerOnMs,
      value: row.readDoubleBE(24),
    });
    count++;
    if (count % BATCH_RECORDS === 0) {
      yield records;
      records = Buffer.alloc(BATCH_RECORDS * RECORD_BYTES);
    }
  }
  if (count !== run.sampleCount)
    throw new Error(`${run.name}: ${count} of ${run.sampleCount} samples were read`);
  yield records.subarray(0, (count % BATCH_RECORDS) * RECORD_BYTES);
}

/**
 * Imports the file that another server's `rebuiltLog` made, as the same run. One that is damaged is
 * deleted, so that it is sent again from its start.
 */
export async function importRebuilt(
  name: string,
  run: RunElsewhere,
  signals: Map<number, SignalInfo>,
  compressed: string,
) {
  const path = await transitFile(randomUUID());
  try {
    const log = createWriteStream(path);
    await pipeline(createReadStream(compressed), createZstdDecompress(), log);
    return await importRecording({ name, path, utcBytes: UTC_BYTES, signals, run });
  } catch (error) {
    await rm(compressed, { force: true });
    throw error;
  } finally {
    await rm(path, { force: true });
  }
}
