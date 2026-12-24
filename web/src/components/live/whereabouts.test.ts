import { expect, test } from "vitest";
import { whereabouts } from "./whereabouts.ts";

const driving = { lat: 45.4, lon: -73.9, speed: 34, age: 0.2, lost: null, stopped: null };
const stopped = { ...driving, speed: 0, stopped: { seconds: 133, atLeast: false } };

test("says whether the car drives or for how long it has stopped", () => {
  expect(whereabouts(driving)).toEqual({ words: "Driving" });
  expect(whereabouts(stopped)).toEqual({ words: "Stopped for 2:13" });
  const unseen = { ...stopped, stopped: { seconds: 45, atLeast: true } };
  expect(whereabouts(unseen).words).toBe("Stopped for at least 0:45");
});

test("never gives an old place for the current one, nor silence for a stop", () => {
  expect(whereabouts({ ...driving, lost: "gps", age: 45 })).toEqual({
    words: "No GPS for 0:45",
    lastSeen: "Driving when last seen",
  });
  expect(whereabouts({ ...stopped, lost: "car", age: 72 })).toEqual({
    words: "No data for 1:12",
    lastSeen: "Stopped when last seen",
  });
  // The server itself went silent: the place it last gave grows old.
  expect(whereabouts(driving, 1.5).words).toBe("Driving");
  expect(whereabouts(driving, 30).words).toBe("No data for 0:30");
});
