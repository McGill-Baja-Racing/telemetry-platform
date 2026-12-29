import { expect, test } from "vitest";

test("groups a list on an iPhone that has no Map.groupBy", async () => {
  Reflect.deleteProperty(Map, "groupBy");
  await import("./oldPhones.ts");
  const groups = Map.groupBy([1, 2, 3], (number) => number % 2);
  expect([...groups]).toEqual([
    [1, [1, 3]],
    [0, [2]],
  ]);
});
