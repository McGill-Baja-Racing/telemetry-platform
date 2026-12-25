import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { debuglog } from "node:util";
import { idleWatch } from "../idle.ts";
import { type Master, MasterError, type MasterLog } from "../master/client.ts";
import { RECORD_BYTES, UTC_BYTES } from "../master/log-format.ts";

const PROGRESS_LOG_INTERVAL_MS = 5_000;

const debug = debuglog("collector");

export type Download = { sampleCount: number; utcBytes: number };

/**
 * Saves the `.utc` companion, which has the GPS time, then the `.bin` log to `path`. Together they
 * are 5× smaller than the master's CSV export, and the master does not have to format any rows.
 * Gives up when `signal` aborts, or when the master sends nothing for 15 s: that is how a lost Wi-Fi
 * link shows up.
 */
export async function downloadLog(
  master: Master,
  log: MasterLog,
  path: string,
  options: { onProgress: (fraction: number) => void; signal: AbortSignal },
): Promise<Download> {
  let bytes = 0;
  const total = log.sizeBytes + log.sampleCount * UTC_BYTES;
  const startedAt = performance.now();
  let loggedAt = startedAt;

  const idle = idleWatch();
  const signal = AbortSignal.any([idle.signal, options.signal]);
  async function* track(chunks: AsyncIterable<Uint8Array>) {
    for await (const chunk of chunks) {
      bytes += chunk.length;
      const progress = Math.min(bytes / total, 1);
      options.onProgress(progress);
      if (performance.now() - loggedAt > PROGRESS_LOG_INTERVAL_MS) {
        loggedAt = performance.now();
        debug(`${log.name}: ${Math.round(progress * 100)}%, ${transferred(bytes, startedAt)}`);
      }
      yield chunk;
    }
  }

  let utcBytes = 0;
  try {
    idle.expect();
    // First, so that a master without `utc` fails before the large `.bin` is downloaded.
    const utc = await master.download(log.name, "utc", signal).catch(withoutCompanion);
    if (utc) await pipeline(utc, idle.watch, track, createWriteStream(path));
    utcBytes = bytes;
    idle.expect();
    const bin = await master.download(log.name, "bin", signal);
    await pipeline(bin, idle.watch, track, createWriteStream(path, { flags: "a" }));
  } finally {
    idle.stop();
  }

  debug(`${log.name}: downloaded ${transferred(bytes, startedAt)}`);
  return { sampleCount: Math.floor((bytes - utcBytes) / RECORD_BYTES), utcBytes };
}

/** Logs recorded before the master stored GPS time have no `.utc` companion. */
function withoutCompanion(error: unknown): null {
  if (!(error instanceof MasterError)) throw error;
  if (error.status === 404) return null;
  if (error.status === 400) throw new Error("the master's firmware is too old to send .utc files");
  throw error;
}

function transferred(bytes: number, startedAt: number) {
  const seconds = (performance.now() - startedAt) / 1000;
  const megabytes = bytes / 1_000_000;
  const rate = megabytes / seconds;
  return `${megabytes.toFixed(1)} MB in ${seconds.toFixed(0)} s (${rate.toFixed(2)} MB/s)`;
}
