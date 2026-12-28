import { expect, test } from "vitest";
import { tableCopy } from "./copyTable.ts";

type Row = { name: string; rpm: number | null; lap: number; low: number; high: number };
const rows: Row[] = [
  { name: "=SUM(A1)\t<b>", rpm: 3138.4, lap: 98.2345, low: 2, high: 14 },
  { name: "Alex", rpm: null, lap: 754, low: 0, high: 7 },
];
const columns = [
  { key: "name", label: "Driver" },
  { key: "rpm", label: "Engine (rpm)", value: (row: Row) => row.rpm },
  { key: "lap", label: "Best lap", text: (row: Row) => (row.lap > 100 ? "12:34" : "1:38.234") },
  {
    key: "range",
    label: "Between (mm)",
    text: () => "shown only",
    parts: [
      { label: "Lowest (mm)", value: (row: Row) => row.low },
      { label: "Highest (mm)", digits: 1, value: (row: Row) => row.high },
    ],
  },
];
const header = ["Driver", "Engine (rpm)", "Best lap", "Lowest (mm)", "Highest (mm)"];

test("a table copies as tab-separated columns, with numbers a spreadsheet reads", () => {
  expect(tableCopy(columns, rows, ".")["text/plain"].split("\n")).toEqual([
    header.join("\t"),
    "SUM(A1) <b>\t3138\t0:01:38.234\t2\t14.0",
    "Alex\t\t0:12:34\t0\t7.0",
  ]);
});

test("with a decimal comma, numbers and times have commas", () => {
  const [, first] = tableCopy(columns, rows, ",")["text/plain"].split("\n");
  expect(first).toBe("SUM(A1) <b>\t3138\t0:01:38,234\t2\t14,0");
});

test("the HTML holds the same cells, escaped", () => {
  const html = tableCopy(columns, rows.slice(0, 1), ".")["text/html"];
  expect(html).toBe(
    '<meta charset="utf-8"><table><tr><th>Driver</th><th>Engine (rpm)</th><th>Best lap</th>' +
      "<th>Lowest (mm)</th><th>Highest (mm)</th></tr><tr><td>SUM(A1) &lt;b&gt;</td>" +
      "<td>3138</td><td>0:01:38.234</td><td>2</td><td>14.0</td></tr></table>",
  );
});

test("a cell without a value, or not read yet, is pasted empty", () => {
  const laps = [
    { key: "best", label: "Best lap", text: () => "–" },
    { key: "typical", label: "Typical lap", text: () => "…" },
  ];
  expect(tableCopy(laps, rows.slice(0, 1), ".")["text/plain"]).toBe("Best lap\tTypical lap\n\t");
});

test("a duration over an hour is written with its hours", () => {
  const driving = [{ key: "time", label: "Driving", text: () => "124:32" }];
  expect(tableCopy(driving, rows.slice(0, 1), ".")["text/plain"]).toBe("Driving\n2:04:32");
});
