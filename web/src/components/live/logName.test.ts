import { expect, test } from "vitest";
import { logName } from "./logName.ts";

test("makes a name the car can save out of what is typed", () => {
  expect(logName("Endurance loop, second stint")).toBe("Endurance_loop_second_stint");
  expect(logName(" Boucle d'été 2 ")).toBe("Boucle_d_ete_2");
  expect(logName("rock-section_3")).toBe("rock-section_3");
  expect(logName(`${"a".repeat(39)} b`)).toBe("a".repeat(39));
  expect(logName(" ?! ")).toBe("");
});
