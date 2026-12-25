/** The master's log files, as described in ESP32DataLogger `docs/LOG_FORMAT.md`. */
import { isEventOrDiagnostics } from "../health/decode.ts";

export const RECORD_BYTES = 16;
export const UTC_BYTES = 8;

/** Logged together: a GPS fix is one of each, at the same time. The master logs km/h × 100. */
export const CAN_ID_SPEED = 0x700;
export const CAN_ID_LATITUDE = 0x701;
export const CAN_ID_LONGITUDE = 0x702;

export type Sample = {
  /** Position in the file, which the `.utc` companion follows. */
  index: number;
  canId: number;
  value: number;
  /** Master clock: milliseconds since it powered on. */
  timestampMs: number;
};

/** The entries of a `.utc` before the GPS fix are 0. */
export type FirstUtc = { index: number; utcMs: number };

type Summary = {
  sampleCount: number;
  /** Of what was recorded: health events can be older, and count only in a log of nothing else. */
  firstTimestampMs: number;
  lastTimestampMs: number;
  /** GPS time minus master clock: constant within a log, it also dates samples before the fix. */
  clockOffsetMs: number | null;
  canIds: Set<number>;
  /** Whether the samples of each signal, taken alone, came in time order. */
  inOrder: boolean;
};

/**
 * Gives the samples many at a time, as one by one is 10 times slower. They come in the order the
 * master received them, not in time order. Skips records without a master time: until July 2026 the
 * master logged every CAN frame, such as state reports (time 0) and eCVT drive frames, and until late
 * September engine frames with a negative time. No session lasts the 2³¹ ms (24.8 days) the firmware
 * allows.
 */
export async function* readSamples(input: AsyncIterable<Uint8Array>): AsyncGenerator<Sample[]> {
  let index = 0;
  for await (const records of wholeRecords(input, RECORD_BYTES)) {
    const samples: Sample[] = [];
    for (let offset = 0; offset < records.length; offset += RECORD_BYTES, index++) {
      const timestampMs = records.readUInt32LE(offset + 12);
      if (timestampMs === 0 || timestampMs >= 2 ** 31) continue;
      const canId = records.readUInt32LE(offset) & 0x7ff;
      const value = decodedValue(canId, records.readInt32LE(offset + 8));
      samples.push({ index, canId, value, timestampMs });
    }
    yield samples;
  }
}

export function decodedValue(canId: number, value: number) {
  return canId === CAN_ID_SPEED ? value / 100 : value;
}

/** Writes at `offset` the record that `readSamples` reads as this sample. */
export function writeRecord(
  records: Buffer,
  offset: number,
  { canId, value, timestampMs }: Omit<Sample, "index">,
) {
  records.writeUInt32LE(canId, offset);
  records.writeUInt32LE(0, offset + 4);
  records.writeInt32LE(canId === CAN_ID_SPEED ? Math.round(value * 100) : value, offset + 8);
  records.writeUInt32LE(timestampMs, offset + 12);
}

/** The unit of `decodedValue`: the one the car names, except for the GPS speed. */
export function decodedUnits(canId: number, units: string): string {
  return canId === CAN_ID_SPEED ? "km/h" : units;
}

/**
 * The first GPS time of a `.utc` companion, and the `index` of the sample it was taken with, or null
 * when the GPS never had a fix. Reads no further than that one.
 */
export async function firstUtc(input: AsyncIterable<Uint8Array>): Promise<FirstUtc | null> {
  let index = 0;
  for await (const entries of wholeRecords(input, UTC_BYTES)) {
    for (let offset = 0; offset < entries.length; offset += UTC_BYTES, index++) {
      const utcMs = entries.readBigInt64LE(offset);
      if (utcMs > 0n) return { index, utcMs: Number(utcMs) };
    }
  }
  return null;
}

export async function summarize(
  batches: AsyncIterable<Sample[]>,
  firstUtc: FirstUtc | null,
): Promise<Summary> {
  let sampleCount = 0;
  const recorded = { first: Number.POSITIVE_INFINITY, last: Number.NEGATIVE_INFINITY };
  const events = { ...recorded };
  let clockOffsetMs: number | null = null;
  const latest = new Map<number, number>();
  let inOrder = true;

  for await (const samples of batches) {
    sampleCount += samples.length;
    for (const { index, canId, timestampMs } of samples) {
      if (index === firstUtc?.index) clockOffsetMs = firstUtc.utcMs - timestampMs;
      const times = isEventOrDiagnostics(canId) ? events : recorded;
      times.first = Math.min(times.first, timestampMs);
      times.last = Math.max(times.last, timestampMs);
      if (timestampMs < (latest.get(canId) ?? 0)) inOrder = false;
      latest.set(canId, timestampMs);
    }
  }

  const { first, last } = Number.isFinite(recorded.first) ? recorded : events;
  return {
    sampleCount,
    firstTimestampMs: first,
    lastTimestampMs: last,
    clockOffsetMs,
    canIds: new Set(latest.keys()),
    inOrder,
  };
}

async function* wholeRecords(input: AsyncIterable<Uint8Array>, size: number) {
  let rest = Buffer.alloc(0);
  for await (const chunk of input) {
    const bytes = Buffer.concat([rest, chunk]);
    const end = bytes.length - (bytes.length % size);
    rest = bytes.subarray(end);
    if (end > 0) yield bytes.subarray(0, end);
  }
}
