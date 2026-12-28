import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, expect, test } from "vitest";
import { app } from "../app.ts";
import { db, sql } from "../db/index.ts";
import { recordings, signals } from "../db/schema.ts";
import { record, utc } from "../master/test-logs.ts";
import { deleteRecordings } from "./test-recordings.ts";

const FIX_MS = Date.parse("2026-11-09T15:00:00.000Z");
const SENT = 0x124;
const imported: number[] = [];

afterAll(async () => {
  await deleteRecordings(imported);
  await db.delete(signals).where(eq(signals.canId, SENT));
  await sql.end();
});

const newKey = () => randomBytes(32).toString("hex");

/**
 * Sends the bytes `from` and on, 7 at a time, so that chunks straddle the end of the `.utc`. The
 * connection is lost after the byte `cut`, if given.
 */
function upload(
  name: string,
  parts: Buffer[],
  { utcBytes = 0, key = newKey(), from = 0, cut = Number.POSITIVE_INFINITY } = {},
) {
  const bytes = Buffer.concat(parts);
  let at = from;
  const body = new ReadableStream({
    pull(controller) {
      if (at >= cut) return controller.error(new Error("The connection is lost"));
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(at, Math.min(at + 7, cut)));
      at = Math.min(at + 7, bytes.length, cut);
    },
  });
  const query = new URLSearchParams({ name, utcBytes: `${utcBytes}`, key, from: `${from}` });
  return app.request(`/api/uploads?${query}`, { method: "POST", body, duplex: "half" });
}

const receivedOf = async (key: string) =>
  (await (await app.request(`/api/uploads/${key}`)).json()) as { received: number };

test("imports a log and its .utc once, recognized by the same hash as the collector's", async () => {
  // A unique value, so that the content is new on every run of the test.
  const bin = Buffer.concat([record(0x0b1, 1000, Date.now() % 1e6), record(0x0b1, 2500, 1600)]);
  const companion = utc(0, FIX_MS);

  const response = await upload("upload.bin", [companion, bin], {
    utcBytes: companion.length,
  });
  expect(response.status).toBe(200);
  const { id, isNew } = (await response.json()) as { id: number; isNew: boolean };
  imported.push(id);
  expect(isNew).toBe(true);

  const [recording] = await db
    .select({
      sha256: recordings.sha256,
      startedAt: recordings.startedAt,
      gpsTime: recordings.gpsTime,
    })
    .from(recordings)
    .where(eq(recordings.id, id));
  const collected = createHash("sha256").update(companion).update(bin).digest("hex");
  expect(recording).toEqual({
    sha256: collected,
    startedAt: new Date(FIX_MS - 1500),
    gpsTime: true,
  });

  const again = await upload("renamed.bin", [companion, bin], {
    utcBytes: companion.length,
  });
  expect(await again.json()).toEqual({ id, isNew: false });
});

test("goes on from what arrived before a cut, and answers again a sender that missed it", async () => {
  const key = newKey();
  const log = Array.from({ length: 20 }, (_, i) => record(0x0b1, i + 1, Date.now() % 1e6));
  const size = Buffer.concat(log).length;
  expect(await receivedOf(key)).toEqual({ received: 0 });
  expect((await upload("cut.bin", log, { key, cut: 100 })).status).toBe(500);
  const { received } = await receivedOf(key);
  expect(received).toBe(100);

  // As when the server lost what it had.
  expect((await upload("cut.bin", log, { key, from: 200 })).status).toBe(409);
  const response = await upload("cut.bin", log, { key, from: received });
  const { id } = (await response.json()) as { id: number };
  imported.push(id);
  const [run] = await db.select().from(recordings).where(eq(recordings.id, id));
  expect(run).toMatchObject({
    sampleCount: 20,
    sha256: createHash("sha256").update(Buffer.concat(log)).digest("hex"),
  });

  expect(await receivedOf(key)).toEqual({ received: size });
  const again = await upload("cut.bin", log, { key, from: size });
  expect(await again.json()).toEqual({ id, isNew: false });
});

test("refuses a file without a whole sample", async () => {
  const response = await upload("empty.bin", [Buffer.alloc(10)]);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "empty.bin has no readings" });
});

test("stores the signals the laptop knows", async () => {
  const signal = { canId: SENT, name: "test_sent", node: "test_node", units: "psi" };
  const response = await app.request("/api/uploads/signals", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify([signal]),
  });
  expect(response.status).toBe(204);
  expect(await db.select().from(signals).where(eq(signals.canId, SENT))).toMatchObject([signal]);
});
