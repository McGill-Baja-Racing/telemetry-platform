import { expect, test } from "vitest";
import { type Frame, heldFrame, toMap, WIDTH } from "./frame.ts";

/** The first `degrees` of a round track of about 200 m across. */
const driven = (degrees: number) => {
  const angles = Array.from({ length: degrees + 1 }, (_, i) => (i * Math.PI) / 180);
  return {
    lat: angles.map((angle) => 45.4 + 0.0009 * Math.sin(angle)),
    lon: angles.map((angle) => -73.9 + 0.0013 * Math.cos(angle)),
  };
};

test("the map of a growing track seldom changes scale, and never loses the car", () => {
  const frames = new Set<Frame>();
  let frame: Frame | undefined;
  for (let degrees = 0; degrees < 360; degrees++) {
    const track = driven(degrees);
    frame = heldFrame(track, frame);
    frames.add(frame);
    const [x, y] = toMap(frame, { lat: track.lat[degrees], lon: track.lon[degrees] });
    expect(Math.min(x, y, WIDTH - x, frame.height - y)).toBeGreaterThan(30);
  }
  expect(frames.size).toBeLessThan(8);
  expect(heldFrame(driven(359), frame)).toBe(frame);
});

test("a new recording is not drawn at the scale of a much larger one", () => {
  const far = { lat: [45.4, 45.5], lon: [-73.9, -73.8] };
  const wide = heldFrame(far);
  expect(heldFrame(driven(90), wide).scale).toBeGreaterThan(wide.scale * 10);
});
