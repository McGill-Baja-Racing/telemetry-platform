import { setTimeout as sleep } from "node:timers/promises";
import { eq } from "drizzle-orm";
import { afterAll, expect, test, vi } from "vitest";
import { db, sql } from "../db/index.ts";
import { recordings } from "../db/schema.ts";
import { connectCar, filled, patience } from "../live/test-live.ts";
import { Master } from "../master/client.ts";
import { RECORD_BYTES } from "../master/log-format.ts";
import { record } from "../master/test-logs.ts";
import { deleteRecordings } from "../recordings/test-recordings.ts";
import { cardLogs, status, sync } from "./collector.ts";

const RENAMED = "collector_test_renamed.bin";
const runs = () => db.select().from(recordings).where(eq(recordings.name, RENAMED));

afterAll(async () => {
  await deleteRecordings((await runs()).map(({ id }) => id));
  await sql.end();
});

test("collects a log during live, and lets a command go first", async (context) => {
  const { master, masterUrl, until, read, send, open, countOf } = await connectCar(context, {
    logger: "running",
    bytesPerSecond: 640_000,
  });
  const samples = Array.from({ length: 40_000 }, (_, i) => record(0x0b1, i + 1, i % 700));
  master.logs.set("collector_test.bin", Buffer.concat(samples));
  await until("recording");
  const rows = await open(10);
  await vi.waitFor(() => expect(filled(rows).length).toBeGreaterThan(3), patience);

  const interrupted = sync(new Master(masterUrl));
  await vi.waitFor(() => expect(countOf("GET /api/logs/download")).toBe(2), patience);
  const { length } = master.requests;
  await sleep(300);
  expect(await read()).toMatchObject({ state: "recording" });
  expect((await send("PATCH", "/logs/collector_test.bin", { name: "busy" })).status).toBe(409);
  // One read may already be on its way when the download begins.
  expect(master.requests.length).toBeLessThanOrEqual(length + 1);
  expect((await send("POST", "/stop")).status).toBe(200);
  await interrupted;
  expect(await cardLogs()).toMatchObject([{ state: "waiting" }]);

  await sync(new Master(masterUrl));
  expect(await cardLogs()).toContainEqual(
    expect.objectContaining({ state: "collected", runId: expect.any(Number) }),
  );

  await send("PATCH", "/logs/collector_test.bin", { name: RENAMED.replace(".bin", "") });
  expect(await runs()).toMatchObject([{ sampleCount: 40_000 }]);
  await sync(new Master(masterUrl));
  expect(countOf("GET /api/logs/download")).toBe(4);
}, 30_000);

test("refuses a log that comes without its end, and tries again 10 minutes later", async (context) => {
  const { master, masterUrl } = await connectCar(context, { missingBytes: RECORD_BYTES });
  const samples = Array.from({ length: 9 }, (_, i) => record(0x0b1, i + 1, i));
  master.logs.set(RENAMED, Buffer.concat(samples));
  const before = await runs();
  await sync(new Master(masterUrl));
  expect(await runs()).toEqual(before);
  expect(await cardLogs()).toMatchObject([{ state: "failed" }]);

  const now = performance.now();
  const clock = vi.spyOn(performance, "now").mockReturnValue(now + 11 * 60_000);
  expect(await cardLogs()).toMatchObject([{ state: "waiting" }]);
  clock.mockRestore();
});

test("collects the other logs when the car cannot read one of them", async (context) => {
  const { master, masterUrl } = await connectCar(context, { unreadable: "a_damaged.bin" });
  for (const name of ["a_damaged.bin", RENAMED]) {
    master.logs.set(name, Buffer.concat([record(0x0b1, 1, 1), record(0x0b1, 2, 3)]));
  }
  const before = status.finished;
  await sync(new Master(masterUrl));
  expect(status.finished).toBe(before + 1);
  await sync(new Master(masterUrl));
  expect(status.finished).toBe(before + 3);
  expect(await cardLogs()).toContainEqual(
    expect.objectContaining({ name: RENAMED, state: "collected" }),
  );
});
