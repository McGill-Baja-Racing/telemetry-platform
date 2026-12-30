import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { debuglog } from "node:util";
import { and, eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import { masterLogs, recordings } from "../db/schema.ts";
import { messageOf, RepeatedError } from "../errors.ts";
import { Master, MasterError, type MasterLog, type SignalInfo } from "../master/client.ts";
import { placeMarks, renameMarks } from "../notes/marks.ts";
import { importRecording } from "../recordings/import.ts";
import { type Download, downloadLog } from "./download.ts";

const SYNC_INTERVAL_MS = 10_000;
const DOWNLOAD_DIR = join(tmpdir(), "baja-collector");

const debug = debuglog("collector");

type Task = { log: string; step: "downloading" | "importing"; progress: number };

type CollectorStatus = {
  master: "online" | "offline";
  current: Task | null;
  /** Collected or failed: a page that polls can miss a short `current`, not this count. */
  finished: number;
  lastError: { message: string; at: Date } | null;
};

export const status: CollectorStatus = {
  master: "offline",
  current: null,
  finished: 0,
  lastError: null,
};

const RETRY_MS = 10 * 60_000;
const failedLogs = new Map<string, number>();
const failedDownloads = new Map<string, number>();
const failure = new RepeatedError();
let card: MasterLog[] = [];
let round = new AbortController();

/** The master answers nothing else while it sends a log. */
export const isDownloading = () => status.current?.step === "downloading";

export function interruptDownload() {
  round.abort(new Error("the car was given a command"));
}

export async function cardLogs() {
  const known = await collectedLogs();
  const stateOf = (log: MasterLog) => {
    if (log.sampleCount === 0) return "empty";
    if (known.has(logKey(log))) return "collected";
    return hasJustFailed(log) ? "failed" : "waiting";
  };
  return card.map(
    (log) => ({ ...log, state: stateOf(log), runId: known.get(logKey(log)) }) as const,
  );
}

export async function renameLog(master: Master, name: string, newName: string) {
  await master.renameLog(name, newName);
  // The car has renamed it: a failure here must not say it has not.
  await renameMarks(name, newName).catch(report);
  const log = card.find((log) => log.name === name);
  if (!log) return;
  log.name = newName;
  const [collected] = await db
    .delete(masterLogs)
    .where(and(eq(masterLogs.name, name), eq(masterLogs.sizeBytes, log.sizeBytes)))
    .returning();
  if (!collected) return;
  await db
    .insert(masterLogs)
    .values({ ...collected, name: newName })
    .onConflictDoNothing();
  await db
    .update(recordings)
    .set({ name: newName })
    .where(and(eq(recordings.id, collected.recordingId), eq(recordings.name, name)));
}

export async function runCollector(masterUrl: string): Promise<never> {
  const master = new Master(masterUrl);
  console.info(`Collecting logs from the master at ${masterUrl}`);
  await rm(DOWNLOAD_DIR, { recursive: true, force: true });
  while (true) {
    await sync(master);
    await sleep(SYNC_INTERVAL_MS);
  }
}

export async function sync(master: Master) {
  round = new AbortController();
  try {
    card = await master.listLogs();
  } catch (error) {
    const answered = error instanceof MasterError;
    setMaster(answered ? "online" : "offline");
    if (answered) report(error);
    else debug(`Master unreachable: ${messageOf(error)}`);
    return;
  }
  setMaster("online");

  try {
    const pending = await newLogs(card);
    debug(`The master has ${card.length} logs, ${pending.length} to collect`);
    if (pending.length > 0) {
      await mkdir(DOWNLOAD_DIR, { recursive: true });
      const signals = await master.signals();
      for (const log of pending) await collect(master, log, signals);
    }
    failure.clear();
  } catch (error) {
    report(error);
  }
}

async function collectedLogs() {
  const logs = await db.select().from(masterLogs);
  return new Map(logs.map((log) => [logKey(log), log.recordingId]));
}

async function newLogs(logs: MasterLog[]): Promise<MasterLog[]> {
  const known = await collectedLogs();
  const isNew = (log: MasterLog) =>
    log.sampleCount > 0 && !known.has(logKey(log)) && !hasJustFailed(log);
  // One the car cannot read goes last, or it would keep the others from ever being collected.
  const failedAt = (log: MasterLog) => failedDownloads.get(logKey(log)) ?? 0;
  return logs
    .filter(isNew)
    .toSorted((a, b) => failedAt(a) - failedAt(b) || a.name.localeCompare(b.name));
}

async function collect(master: Master, log: MasterLog, signals: Map<number, SignalInfo>) {
  const path = join(DOWNLOAD_DIR, randomUUID());
  const current: Task = { log: log.name, step: "downloading", progress: 0 };
  status.current = current;
  debug(`${log.name}: downloading ${log.sampleCount} samples`);

  try {
    const onProgress = (progress: number) => {
      current.progress = progress;
    };
    const options = { onProgress, signal: round.signal };
    const downloaded = await downloadLog(master, log, path, options).catch((error) => {
      failedDownloads.set(logKey(log), performance.now());
      throw new Error(`Download of ${log.name} failed`, { cause: error });
    });

    current.step = "importing";
    await store(log, path, downloaded, signals).catch((error) => {
      failedLogs.set(logKey(log), performance.now());
      throw new Error(`${log.name} was not imported, next try in 10 minutes`, { cause: error });
    });
  } finally {
    status.current = null;
    status.finished++;
    await rm(path, { force: true });
  }
}

async function store(
  log: MasterLog,
  path: string,
  download: Download,
  signals: Map<number, SignalInfo>,
) {
  if (download.sampleCount !== log.sampleCount) {
    throw new Error(
      `its download has ${download.sampleCount} samples instead of ${log.sampleCount}`,
    );
  }
  const startedAt = performance.now();
  const { utcBytes } = download;
  const recording = await importRecording({ name: log.name, path, utcBytes, signals });
  // Before the log counts as collected: after a failure or restart, its marks are placed again.
  await placeMarks(log.name, recording.id, path, utcBytes);
  await db
    .insert(masterLogs)
    .values({ name: log.name, sizeBytes: log.sizeBytes, recordingId: recording.id });
  console.info(recording.isNew ? `Imported ${log.name}` : `${log.name} was already imported`);
  debug(`${log.name}: stored in ${((performance.now() - startedAt) / 1000).toFixed(1)} s`);
}

function logKey(log: { name: string; sizeBytes: number }) {
  return `${log.name}:${log.sizeBytes}`;
}

function hasJustFailed(log: MasterLog) {
  const failedAt = failedLogs.get(logKey(log));
  return failedAt !== undefined && performance.now() - failedAt < RETRY_MS;
}

function setMaster(state: CollectorStatus["master"]) {
  if (status.master !== state) console.info(`Master ${state}`);
  status.master = state;
}

function report(error: unknown) {
  if (failure.isNew(error)) console.error(error);
  status.lastError = { message: messageOf(error), at: new Date() };
}
