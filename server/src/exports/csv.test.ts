import { expect, test } from "vitest";
import { csvLine, type ExportRun, longRows, type Sample, wideRows } from "./csv.ts";

async function text(chunks: AsyncIterable<string>) {
  let all = "";
  for await (const chunk of chunks) all += chunk;
  return all;
}

async function* batches(...list: Sample[][]) {
  yield* list;
}

const run: ExportRun = { name: "a,b", startMs: 1000, gpsTime: true };
const accel = { canId: 1, divisor: 1000 };
const brake = { canId: 2, divisor: 1 };

test("quotes the fields that need it", () => {
  expect(csvLine(["a", 'b"c', "d,e;f"], ".")).toBe('a,"b""c","d,e;f"\r\n');
  expect(csvLine(["a,b", "c;d"], ",")).toBe('a,b;"c;d"\r\n');
});

test("leaves out what a spreadsheet would run as a formula", () => {
  expect(csvLine(['=HYPERLINK("x")', "+-@1", "-5 mm", "a=b"], ".")).toBe(
    '"HYPERLINK(""x"")",1,5 mm,a=b\r\n',
  );
});

test("rows at a fixed rate hold each value up to a second, across batches", async () => {
  const samples = batches(
    [
      [1000, 1, 1500],
      [1100, 2, 7],
    ],
    [[1250, 1, 2500]],
  );
  const span = { fromMs: 1000, toMs: 1300 };
  expect(
    await text(wideRows(samples, run, ["time", accel, brake], { stepMs: 100 }, span, ".")),
  ).toBe("0.000,1.5,\r\n0.100,1.5,7\r\n0.200,1.5,7\r\n0.300,2.5,7\r\n");

  const stopped = batches([[1100, 2, 7]]);
  const long = { fromMs: 1000, toMs: 2500 };
  expect(await text(wideRows(stopped, run, [brake], { stepMs: 500 }, long, "."))).toBe(
    "\r\n7\r\n7\r\n\r\n",
  );
});

test("a gap streams instead of waiting whole in memory", async () => {
  const endless = { fromMs: 1000, toMs: Number.MAX_SAFE_INTEGER };
  const samples = batches([[1000, 1, 1500]]);
  const chunks = wideRows(samples, run, ["time", accel], { stepMs: 1 }, endless, ".");
  const { value } = await chunks.next();
  expect(value).toMatch(/^0\.000,1\.5\r\n0\.001,1\.5\r\n/);
  await chunks.return(undefined);
});

test("one row per sample of a signal, with earlier samples filling the first one", async () => {
  const samples = batches([
    [900, 1, 3000],
    [950, 2, 1],
    [1000, 2, 2],
    [1010, 1, 4000],
    [1020, 2, 3],
  ]);
  const noGps = { ...run, gpsTime: false };
  const cells = ["run" as const, "utc" as const, accel, brake];
  const span = { fromMs: 1000, toMs: 2000 };
  expect(await text(wideRows(samples, noGps, cells, { canId: 2 }, span, "."))).toBe(
    '"a,b",,3,2\r\n"a,b",,4,3\r\n',
  );
});

test("one row per sample of every known signal, as the logger writes it", async () => {
  const signals = new Map([
    [1, { name: "mpu_accel_z", node: "mpu_node_3", units: "g", divisor: 1000 }],
  ]);
  const samples = batches([
    [1000, 1, 1234],
    [1010, 99, 5],
  ]);
  expect(await text(longRows(samples, run, signals, true, "."))).toBe(
    '"a,b",0.000,1970-01-01T00:00:01.000Z,mpu_accel_z,mpu_node_3,1.234,g\r\n',
  );
});

test("with a decimal comma, fields are parted with semicolons and numbers have commas", async () => {
  const gyro = { name: "mpu_gyro_x", node: "a;b", units: "°/s", divisor: 1000 };
  expect(
    await text(longRows(batches([[1250, 1, -500]]), run, new Map([[1, gyro]]), true, ",")),
  ).toBe('a,b;0,250;1970-01-01T00:00:01.250Z;mpu_gyro_x;"a;b";-0,5;°/s\r\n');
  const span = { fromMs: 1000, toMs: 1100 };
  const samples = batches([[1000, 1, 1500]]);
  expect(await text(wideRows(samples, run, ["time", accel], { stepMs: 100 }, span, ","))).toBe(
    "0,000;1,5\r\n0,100;1,5\r\n",
  );
});
