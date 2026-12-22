import { constants, openAsBlob } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { recordings, signals } from "../db/schema.ts";
import { messageOf, RepeatedError } from "../errors.ts";

const OUTBOX_DIR = "outbox";
const SEND_INTERVAL_MS = 30_000;

type Cloud = {
  url: string;
  password: string;
  /** While the car sends its logs, nothing starts being sent online. */
  isCarBusy: () => boolean;
};

/** A log waits as `<sha256>-<utcBytes>`: its `.utc` then its `.bin`, the body of an upload. */
const fileOf = (sha256: string, utcBytes: number) => join(OUTBOX_DIR, `${sha256}-${utcBytes}`);

/** Keeps a copy of an imported log until `runOutbox` has sent it. */
export async function keepLog(path: string, sha256: string, utcBytes: number) {
  const file = fileOf(sha256, utcBytes);
  await mkdir(OUTBOX_DIR, { recursive: true });
  // Renamed once whole: a crash during the copy must not leave half a log to send.
  await copyFile(path, `${file}.part`, constants.COPYFILE_FICLONE);
  await rename(`${file}.part`, file);
}

/** The size of the `.utc` of each log that waits, by the log's hash. */
export async function waitingLogs() {
  const files = await readdir(OUTBOX_DIR).catch(() => []);
  const waiting = files.flatMap((file) => {
    const [, sha256, utcBytes] = /^([0-9a-f]{64})-(\d+)$/.exec(file) ?? [];
    return sha256 ? [[sha256, Number(utcBytes)] as const] : [];
  });
  return new Map(waiting);
}

/** Sends the logs that wait, whenever the online server answers. */
export async function runOutbox(cloud: Cloud): Promise<never> {
  console.info(`Sending runs to ${cloud.url}`);
  const failure = new RepeatedError();
  while (true) {
    try {
      await sendLogs(cloud);
      failure.clear();
    } catch (error) {
      if (failure.isNew(error)) console.error(`Runs wait to be sent online: ${messageOf(error)}`);
    }
    await sleep(SEND_INTERVAL_MS);
  }
}

/** Stops at the first failure. What was sent has left the outbox, so the next round goes on. */
export async function sendLogs(cloud: Cloud) {
  const waiting = await waitingLogs();
  if (waiting.size === 0) return;
  const cookie = await signIn(cloud);
  await request(cloud, "/api/uploads/signals", {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(await db.select().from(signals)),
  });

  // The name comes from the database, as the run may have been renamed since.
  const runs = await db
    .select({ name: recordings.name, sha256: recordings.sha256 })
    .from(recordings)
    .where(inArray(recordings.sha256, [...waiting.keys()]));
  for (const { name, sha256 } of runs) {
    if (cloud.isCarBusy()) return;
    const utcBytes = waiting.get(sha256) ?? 0;
    const file = fileOf(sha256, utcBytes);
    const query = new URLSearchParams({ name, utcBytes: String(utcBytes) });
    await request(cloud, `/api/uploads?${query}`, {
      method: "POST",
      headers: { cookie },
      body: await openAsBlob(file),
    });
    await rm(file);
    console.info(`Sent ${name}`);
  }
}

async function signIn(cloud: Cloud) {
  const response = await request(cloud, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: cloud.password }),
  });
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function request(cloud: Cloud, path: string, init: RequestInit) {
  const response = await fetch(new URL(path, cloud.url), init);
  if (response.ok) return response;
  throw new Error(`${cloud.url} answered ${response.status}: ${await response.text()}`);
}
