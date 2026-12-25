/**
 * Samples as PostgreSQL's binary `COPY` reads and writes them, which takes a third of the time of
 * its text format. A row is `(time, recording_id, can_id, value)`: how many columns it has, then the
 * size of each one and its value.
 */

/** PostgreSQL counts microseconds from 2000-01-01. */
const EPOCH_MS = Date.UTC(2000);

export const COPY_START = Buffer.from("PGCOPY\n\xff\r\n\0\0\0\0\0\0\0\0\0", "latin1");
export const COPY_END = Buffer.from([0xff, 0xff]);
export const ROW_BYTES = 40;
const BATCH_BYTES = 2 ** 16;

type SampleRow = { timeMs: number; recordingId: number; canId: number; value: number };

export function writeRow(
  rows: Buffer,
  offset: number,
  { timeMs, recordingId, canId, value }: SampleRow,
) {
  const microseconds = (timeMs - EPOCH_MS) * 1000;
  rows.writeInt16BE(4, offset);
  rows.writeInt32BE(8, offset + 2);
  rows.writeInt32BE(Math.floor(microseconds / 2 ** 32), offset + 6);
  rows.writeUInt32BE(microseconds >>> 0, offset + 10);
  rows.writeInt32BE(4, offset + 14);
  rows.writeInt32BE(recordingId, offset + 18);
  rows.writeInt32BE(2, offset + 22);
  rows.writeInt16BE(canId, offset + 26);
  rows.writeInt32BE(8, offset + 28);
  rows.writeDoubleBE(value, offset + 32);
}

export function readRow(rows: Buffer, offset: number): SampleRow {
  const microseconds = rows.readInt32BE(offset + 6) * 2 ** 32 + rows.readUInt32BE(offset + 10);
  return {
    timeMs: EPOCH_MS + microseconds / 1000,
    recordingId: rows.readInt32BE(offset + 18),
    canId: rows.readInt16BE(offset + 26),
    value: rows.readDoubleBE(offset + 32),
  };
}

/** The rows in what a `COPY` sends, many at a time, wherever its chunks are cut. */
export async function* wholeRows(copied: AsyncIterable<Buffer>) {
  let waiting: Buffer[] = [];
  let size = 0;
  let start = COPY_START.length;
  for await (const chunk of copied) {
    waiting.push(chunk);
    size += chunk.length;
    if (size < BATCH_BYTES) continue;
    const bytes = Buffer.concat(waiting);
    const end = size - ((size - start) % ROW_BYTES);
    yield bytes.subarray(start, end);
    waiting = [bytes.subarray(end)];
    size -= end;
    start = 0;
  }
  yield Buffer.concat(waiting).subarray(start, size - COPY_END.length);
}
