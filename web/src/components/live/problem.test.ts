import { expect, test } from "vitest";
import { problemOf } from "./problem.ts";

test("a line of the health report reads as the rest of the app", () => {
  expect(problemOf("critical: engine_node_5: not responding")).toEqual({
    tone: "crit",
    title: "Engine node",
    effect: "Not responding",
  });
  expect(
    problemOf("warning: brake_node_1: rear_brake_pressure: no readings; CAN sends failed"),
  ).toEqual({
    tone: "warn",
    title: "Brake node",
    effect: "Rear brake pressure: no readings; CAN sends failed",
  });
  expect(problemOf("anything else")).toEqual({ tone: "warn", title: "anything else" });
});
