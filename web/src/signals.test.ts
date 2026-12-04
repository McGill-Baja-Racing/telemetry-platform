import { expect, test } from "vitest";
import { chartableSignals, nameCalculated } from "./signals.ts";

test("lists sensors first, unknown CAN IDs by number, and no health frames", () => {
  const groups = chartableSignals([
    { name: "unknown_0x098", node: "unknown", units: "raw" },
    { name: "engine_rpm", node: "engine_node_5", units: "rpm" },
    { name: "engine_node_5_status", node: "node_health", units: "raw" },
    { name: "engine_rpm_aim", node: "aim_evo4s", units: "rpm" },
  ]);

  expect([...groups].map(([node, list]) => [node, list.map((signal) => signal.label)])).toEqual([
    ["Engine node", ["Engine speed"]],
    ["AiM dash", ["Engine speed, AiM"]],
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
