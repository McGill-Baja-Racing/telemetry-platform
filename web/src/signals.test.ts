import { expect, test } from "vitest";
import {
  allOf,
  chartableSignals,
  chartsOf,
  nameCalculated,
  nameSignals,
  nodeLabel,
  signalLabel,
} from "./signals.ts";

test("lists sensors first, unknown CAN IDs by number, and no health frames", () => {
  const groups = chartableSignals([
    { name: "unknown_0x098", node: "unknown", units: "raw" },
    { name: "engine_rpm", node: "engine_node_5", units: "rpm" },
    { name: "engine_node_5_status", node: "node_health", units: "raw" },
    { name: "engine_rpm_aim", node: "aim_evo4s", units: "rpm" },
  ]);

  expect([...groups].map(([node, list]) => [node, list.map((signal) => signal.label)])).toEqual([
    ["Engine node", ["Engine speed"]],
    ["AiM dash", ["Engine speed (AiM)"]],
    ["Unknown CAN IDs", ["Unknown 0x098"]],
  ]);
});

test("names calculated signals by their formula, in their team's colour, before unknown CAN IDs", () => {
  nameCalculated([{ key: "calc_7", name: "CVT ratio", team: "Powertrain" }]);
  const groups = chartableSignals([
    { name: "unknown_0x098", node: "unknown", units: "raw" },
    { name: "calc_7", node: "calculated", units: "" },
    { name: "engine_rpm", node: "engine_node_5", units: "rpm" },
  ]);

  expect([...groups.keys()]).toEqual(["Engine node", "Calculated", "Unknown CAN IDs"]);
  expect(groups.get("Calculated")?.[0]).toMatchObject({
    label: "CVT ratio",
    color: "powertrain",
    chart: "CVT ratio",
    digits: 2,
  });
});

test("leaves a signal's name to its chart's title when they are the same", () => {
  const signals = [
    { name: "gps_speed", node: "master_gps", units: "km/h" },
    { name: "mpu_accel_x", node: "mpu_node_3", units: "g" },
  ];
  const charts = chartsOf(allOf(chartableSignals(signals)), {});
  expect(charts.map(({ title, series }) => [title, series[0].label])).toEqual([
    ["GPS speed", ""],
    ["Acceleration", "X"],
  ]);
});

const hubs = ["fl", "fr", "rl", "rr"].map((corner) => `hub_temp_${corner}`);
const sensors = [
  { name: "engine_rpm", node: "engine_node_5", units: "rpm" },
  ...hubs.map((name) => ({ name, node: "hub_node_9", units: "°C" })),
];
const shown = () => [...chartableSignals(sensors).values()].flat();

test("a sensor the code does not know takes the name, chart, decimals and board people give it", () => {
  const chart = "Hub temperature";
  nameSignals([
    { key: "hub_temp_fl", label: "Front left hub", chart, digits: 1 },
    ...hubs.slice(1).map((key) => ({ key, label: null, chart, digits: null })),
    { key: "node/hub_node_9", label: "Hub board", chart: null, digits: null },
  ]);

  expect(shown()[1]).toMatchObject({ label: "Front left hub", digits: 1, node: "Hub board" });
  expect(shown()[2]).toMatchObject({ label: "Hub temp fr", digits: 0 });
  const [, temperatures] = chartsOf(shown(), {});
  expect(temperatures).toMatchObject({ title: chart, unit: "°C", names: hubs });
  expect(new Set(temperatures.series.map(({ color }) => color)).size).toBe(4);

  nameSignals([]);
  expect([signalLabel("hub_temp_fl"), nodeLabel("hub_node_9")]).toEqual([
    "Hub temp fl",
    "Hub node 9",
  ]);
});

test("signals of different units never share an axis, even when put on the same chart", () => {
  nameSignals([{ key: "hub_temp_fl", label: null, chart: "Engine speed", digits: null }]);
  expect(chartsOf(shown().slice(0, 2), {}).map(({ title, unit }) => [title, unit])).toEqual([
    ["Engine speed", "rpm"],
    ["Engine speed, °C", "°C"],
  ]);
  nameSignals([]);
});
