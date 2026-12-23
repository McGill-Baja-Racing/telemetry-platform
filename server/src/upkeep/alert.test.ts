import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { upkeepAlert } from "./alert.ts";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "baja-backups-"));
});
afterEach(() => rm(folder, { recursive: true }));

async function backupAged(days: number, name = `${days}.dump`) {
  const path = join(folder, name);
  await writeFile(path, "");
  const time = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  await utimes(path, time, time);
}

// No disk limit here, so that a machine with little room does not fail these.
const alert = () => upkeepAlert(folder, 0);

test("says when backups stop, going by the newest one", async () => {
  expect(await alert()).toBe("No backup yet");
  await backupAged(9);
  await backupAged(0, "half.dump.part");
  expect(await alert()).toBe("No backup for 9 days");
  await backupAged(2);
  expect(await alert()).toBeNull();
});

test("says first that the disk is nearly full", async () => {
  expect(await upkeepAlert(folder, Number.POSITIVE_INFINITY)).toMatch(/^Disk almost full: \d+ GB/);
});

test("says nothing of backups on a computer that makes none", async () => {
  expect(await upkeepAlert(undefined, 0)).toBeNull();
});
