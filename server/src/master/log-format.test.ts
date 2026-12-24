import { Readable } from "node:stream";
import { expect, test } from "vitest";
import { decodedUnits, firstUtc, readSamples, summarize } from "./log-format.ts";
import { record, utc } from "./test-logs.ts";

test("decodes the worked example from LOG_FORMAT.md", async () => {
  const log = Readable.from([Buffer.from("b100000000000000dc050000e8030000", "hex")]);

  expect((await Array.fromAsync(readSamples(log))).flat()).toEqual([
    { index: 0, canId: 0x0b1, value: 1500, timestampMs: 1000 },
  ]);
});

test("decodes GPS speed in km/h", async () => {
  const log = Readable.from([Buffer.concat([record(0x700, 2500, 1250), record(0x123, 800, -42)])]);

  expect((await Array.fromAsync(readSamples(log))).flat()).toEqual([
    { index: 0, canId: 0x700, value: 12.5, timestampMs: 2500 },
    { index: 1, canId: 0x123, value: -42, timestampMs: 800 },
  ]);
  expect(decodedUnits(0x700, "km/h_x100")).toBe("km/h");
  expect(decodedUnits(0x0b1, "psi")).toBe("psi");
});

test("reads records split across chunks and drops an incomplete last one", async () => {
  const bytes = Buffer.concat([1000, 1010, 1020].map((time) => record(0x0b1, time, 1500)));
  const log = Readable.from([
    bytes.subarray(0, 10),
    bytes.subarray(10, 25),
    bytes.subarray(25, 40),
  ]);

  const samples = (await Array.fromAsync(readSamples(log))).flat();
  expect(samples.map((sample) => sample.timestampMs)).toEqual([1000, 1010]);
});

test("finds the first GPS time in a .utc companion", async () => {
  const utcMs = Date.parse("2026-11-09T15:00:00.000Z");

  expect(await firstUtc(Readable.from([utc(0, 0), utc(utcMs, utcMs + 10)]))).toEqual({
    index: 2,
    utcMs,
  });
  expect(await firstUtc(Readable.from([utc(0, 0)]))).toBeNull();
});

test("dates the samples recorded before the GPS fix", async () => {
  const records = [record(0x0b1, 1000, 1500), record(0x700, 2500, 1250), record(0x123, 800, 42)];
  const utcMs = Date.parse("2026-11-09T15:00:00.000Z");

  const log = Readable.from([Buffer.concat(records)]);
  expect(await summarize(readSamples(log), { index: 1, utcMs })).toEqual({
    sampleCount: 3,
    firstTimestampMs: 800,
    lastTimestampMs: 2500,
    clockOffsetMs: utcMs - 2500,
    canIds: new Set([0x0b1, 0x700, 0x123]),
    inOrder: true,
  });
});

test("starts a run with what it recorded, not with a health event kept from before", async () => {
  const kept = [record(0xe4, 1000, 0x00800c0e), record(0xf0, 9000, 0)];
  const recorded = [record(0xd0, 5000, 0x00080000), record(0x0b1, 5200, 1500)];
  const timesOf = async (records: Buffer[]) => {
    const summary = await summarize(readSamples(Readable.from([Buffer.concat(records)])), null);
    return [summary.sampleCount, summary.firstTimestampMs, summary.lastTimestampMs];
  };

  expect(await timesOf([...kept, ...recorded])).toEqual([4, 5000, 5200]);
  expect(await timesOf(kept)).toEqual([2, 1000, 9000]);
});
