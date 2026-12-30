import { expect, test } from "vitest";
import { alertOf, problemOf } from "./problem.ts";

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

test("the car bar says what stops data, and not a mere warning", () => {
  const restarted = "warning: brake_node_1: restarted 1 time, last: brownout";
  expect(alertOf([])).toBeUndefined();
  expect(alertOf([restarted])).toBeUndefined();
  const silent = "critical: engine_node_5: not responding";
  expect(alertOf([restarted, silent])).toBe("Engine node: not responding");
  expect(alertOf([silent, "error: master: SD card write failed"])).toBe(
    "Engine node: not responding, +1 more",
  );
  const several = "error: master: CAN sends failed; off the CAN bus; GPS has no fix";
  expect(alertOf([several, silent])).toBe("Logger: CAN sends failed, +3 more");
});
