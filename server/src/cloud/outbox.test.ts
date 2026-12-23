import { randomInt } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type HttpBindings, serve } from "@hono/node-server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { app } from "../app.ts";
import { db, sql } from "../db/index.ts";
import { recordings } from "../db/schema.ts";
import { record, utc } from "../master/test-logs.ts";
import { importRecording } from "../recordings/import.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";
import { keepLog, sendLogs, waitingLogs } from "./outbox.ts";

const { password } = vi.hoisted(() => {
  const password = "a password for the tests";
  process.env.APP_PASSWORD = password;
  process.env.CLOUD_URL = "http://cloud.test";
  return { password };
});

const NAME = "outbox_test.bin";
const startFolder = process.cwd();
let folder: string;
let cloud: Parameters<typeof sendLogs>[0];
/** What the online server does with the next upload, before its own work. */
let onUpload: (bindings: HttpBindings) => unknown = () => {};

/** The names of the signals the laptop last sent. */
let sentSignals: string[] = [];

const server = serve({
  port: 0,
  fetch: async (request, env) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/uploads") await onUpload(env as HttpBindings);
    // Not stored: both sides share the test database, and it would bring back the signals that
    // another test deletes in the meantime.
    if (pathname === "/api/uploads/signals") {
      const signals = (await request.json()) as { name: string }[];
      sentSignals = signals.map(({ name }) => name);
      return new Response(null, { status: 204 });
    }
    return app.fetch(request);
  },
});

// The outbox is in the working folder, where the laptop's own may have logs waiting.
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "outbox-test-"));
  process.chdir(folder);
  if (!server.listening) await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  cloud = { url: `http://localhost:${port}`, password, isCarBusy: () => false };
});

const stored = () => db.select().from(recordings).where(eq(recordings.name, NAME));

afterAll(async () => {
  server.close();
  await deleteRecordings((await stored()).map(({ id }) => id));
  await sql.end();
  process.chdir(startFolder);
  await rm(folder, { recursive: true });
});

test("sends a collected log once, after a cut and when it is sent again", async () => {
  const path = join(folder, "log");
  const companion = utc(Date.parse("2026-11-09T15:00:00.000Z"));
  // Larger than what the network buffers, so that a cut falls in the middle.
  const records = Array.from({ length: 50_000 }, (_, i) => record(0x0b1, i + 1, randomInt(1000)));
  await writeFile(path, Buffer.concat([companion, ...records]));
  const utcBytes = companion.length;
  const local = await importRecording({ name: "log.bin", path, utcBytes, signals: new Map() });
  await db.update(recordings).set({ name: NAME }).where(eq(recordings.id, local.id));
  expect((await waitingLogs()).size).toBe(1);

  await sendLogs({ ...cloud, isCarBusy: () => true });
  expect((await waitingLogs()).size).toBe(1);

  onUpload = ({ incoming }) => {
    incoming.once("data", () => incoming.destroy());
  };
  await expect(sendLogs(cloud)).rejects.toThrow();
  expect((await waitingLogs()).size).toBe(1);

  // The laptop and the online server share the test database: forget the laptop's run to see the
  // online one arrive.
  onUpload = () => deleteRecordings([local.id]);
  await sendLogs(cloud);
  expect((await waitingLogs()).size).toBe(0);
  expect(sentSignals).toContain("engine_rpm");
  const [online] = await stored();
  expect(online.id).not.toBe(local.id);
  expect(online).toMatchObject({ sampleCount: records.length, gpsTime: true });

  onUpload = () => {};
  await keepLog(path, online.sha256, utcBytes);
  await sendLogs(cloud);
  expect((await waitingLogs()).size).toBe(0);
  expect(await stored()).toEqual([online]);
});

test("keeps the logs when the online server refuses the password", async () => {
  await writeFile("log", "");
  await keepLog("log", "0".repeat(64), 0);
  await expect(sendLogs({ ...cloud, password: "an old one" })).rejects.toThrow("Wrong password");
  expect((await waitingLogs()).size).toBe(1);
});
