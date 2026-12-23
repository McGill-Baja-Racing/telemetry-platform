import { readdir, stat, statfs } from "node:fs/promises";
import { join } from "node:path";
import { env } from "../env.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_DAYS = 3;
const FEW_BYTES = 10e9;

/** A folder that is not there fills no disk: the missing backup is told below. */
async function freeBytes(folder: string) {
  const disk = await statfs(folder).catch(() => null);
  // Not `bsize`: on the folder Docker shares from a Mac it is 256 times the block the disk counts in.
  return disk ? disk.bavail * disk.frsize : Number.POSITIVE_INFINITY;
}

async function lastBackupMs(folder: string) {
  const names = await readdir(folder).catch(() => []);
  const dumps = names.filter((name) => name.endsWith(".dump"));
  const times = await Promise.all(
    dumps.map(async (name) => (await stat(join(folder, name))).mtimeMs),
  );
  return times.length ? Math.max(...times) : null;
}

/**
 * What whoever looks after this computer has to know, in the words the car bar shows, or `null`
 * while all is well. `backups` is the folder the daily backups go to, when there are any.
 */
export async function upkeepAlert(backups = env.BACKUP_DIR, fewBytes = FEW_BYTES) {
  // In a container, these are the disk Docker keeps the database on, and the computer's own.
  const disks = backups ? [".", backups] : ["."];
  const free = Math.min(...(await Promise.all(disks.map(freeBytes))));
  if (free < fewBytes) return `Disk almost full: ${Math.floor(free / 1e9)} GB left`;
  if (!backups) return null;
  const last = await lastBackupMs(backups);
  if (last === null) return "No backup yet";
  const days = Math.floor((Date.now() - last) / DAY_MS);
  return days < STALE_DAYS ? null : `No backup for ${days} days`;
}
