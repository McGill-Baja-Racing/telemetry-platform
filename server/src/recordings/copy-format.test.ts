import { expect, test } from "vitest";
import { COPY_END, COPY_START, ROW_BYTES, readRow, wholeRows, writeRow } from "./copy-format.ts";

test("reads the rows written, wherever the stream is cut", async () => {
  const written = [
    { timeMs: Date.parse("2026-11-09T15:00:00.250Z"), recordingId: 7, canId: 0x700, value: 12.5 },
    { timeMs: 0, recordingId: 7, canId: 0x0b1, value: -42 },
    { timeMs: 1, recordingId: 7, canId: 0x0b1, value: 0 },
  ];
  const rows = Buffer.alloc(written.length * ROW_BYTES);
  for (const [i, row] of written.entries()) writeRow(rows, i * ROW_BYTES, row);
  const copied = Buffer.concat([COPY_START, rows, COPY_END]);

  for (const size of [1, 7, ROW_BYTES, copied.length]) {
    async function* cut() {
      for (let at = 0; at < copied.length; at += size) yield copied.subarray(at, at + size);
    }
    const read = [];
    for await (const some of wholeRows(cut())) {
      for (let at = 0; at < some.length; at += ROW_BYTES) read.push(readRow(some, at));
    }
    expect(read).toEqual(written);
  }
});
