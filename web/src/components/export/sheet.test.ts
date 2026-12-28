import { expect, test } from "vitest";
import { builtInSheets } from "./sheet.ts";

test("makes a sheet of what the charts show and one of every readable signal", () => {
  const recorded = [
    { name: "engine_rpm", node: "engine_node_5", units: "rpm" },
    { name: "engine_node_5_status", node: "node_health", units: "raw" },
    { name: "gps_speed", node: "master_gps", units: "km/h" },
  ];
  const { charts, every, raw } = builtInSheets(recorded, ["gps_speed", "front_brake_pressure"]);
  expect(charts.columns).toEqual([
    { signal: "time", heading: "Time (s)" },
    { signal: "gps_speed", heading: "GPS speed (km/h)" },
  ]);
  expect(every.columns.map(({ signal }) => signal)).toEqual([
    "time",
    "utc",
    "engine_rpm",
    "gps_speed",
  ]);
  expect(raw).toMatchObject({ key: "all", name: "Raw log", raw: true });
});
