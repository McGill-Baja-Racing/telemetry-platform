import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Sql, TransactionSql } from "postgres";
import { keepLog } from "../cloud/outbox.ts";
import { sql } from "../db/index.ts";
import { env } from "../env.ts";
import type { SignalInfo } from "../master/client.ts";
import {
  decodedUnits,
  firstUtc,
  readSamples,
  type Sample,
  summarize,
} from "../master/log-format.ts";

const COPY_BATCH_ROWS = 5_000;
const UNKNOWN_NODE = "unknown";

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
};

/**
 * Imports a log as a recording, unless one with the same content exists. Reads the samples twice:
 * the GPS clock offset must be known before copying the first one.
 */
export async function importRecording(file: LogFile): Promise<{ id: number; isNew: boolean }> {
  const { path, utcBytes } = file;
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  const sha256 = hash.digest("hex");
  const [existing] = await sql<{ id: number }[]>`
    select id from recordings where sha256 = ${sha256}
  `;
  if (existing) return { id: existing.id, isNew: false };

  const samples = () => readSamples(createReadStream(path, { start: utcBytes }));
  const first = utcBytes > 0 ? await firstUtc(createReadStream(path, { end: utcBytes - 1 })) : null;
  const summary = await summarize(samples(), first);
  if (summary.sampleCount === 0) throw new Error(`${file.name} has no samples`);
  const offsetMs = summary.clockOffsetMs ?? 0;

  return sql.begin(async (tx) => {
    const [{ id }] = await tx<{ id: number }[]>`
      insert into recordings ${tx({
        name: file.name,
        sha256,
        started_at: new Date(offsetMs + summary.firstTimestampMs).toISOString(),
        ended_at: new Date(offsetMs + summary.lastTimestampMs).toISOString(),
        gps_time: summary.clockOffsetMs !== null,
        sample_count: summary.sampleCount,
      })}
      returning id
    `;

    const signals = [...summary.canIds].map((canId) => {
      const info = file.signals.get(canId);
      return info
        ? { canId, ...info, units: decodedUnits(canId, info.units) }
        : unknownSignal(canId);
    });
    await storeSignals(tx, signals);

    const copy = await tx`copy samples (time, recording_id, can_id, value) from stdin`.writable();
    await pipeline(Readable.from(copyRows(samples(), id, offsetMs)), copy);
    await writeSeconds(tx, id);
    // Before the commit, so that no run is ever stored here without being sent.
    if (env.CLOUD_URL) await keepLog(path, sha256, utcBytes);

    return { id, isNew: true };
  });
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

/** Fills `sample_seconds` from a recording's samples. */
export function writeSeconds(tx: TransactionSql, recordingId: number) {
  return tx`
    insert into sample_seconds (time, recording_id, can_id, min, max, min_first)
    select time_bucket('1 second', time), recording_id, can_id, min(value), max(value),
      first(time, value) <= last(time, value)
    from samples where recording_id = ${recordingId}
    group by 1, 2, 3
  `;
}

/** Sends rows in batches: one write per row made `COPY` 4× slower. */
async function* copyRows(samples: AsyncIterable<Sample>, recordingId: number, offsetMs: number) {
  let batch = "";
  let rows = 0;
  for await (const sample of samples) {
    const time = new Date(offsetMs + sample.timestampMs).toISOString();
    batch += `${time}\t${recordingId}\t${sample.canId}\t${sample.value}\n`;
    rows++;
    if (rows === COPY_BATCH_ROWS) {
      yield batch;
      batch = "";
      rows = 0;
    }
  }
  if (batch) yield batch;
}
