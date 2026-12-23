import { expect, test } from "vitest";
import { findStartLine } from "./circuit.ts";
import { addFix, emptyTrack, planeAt } from "./track.ts";

const PADDOCK = { lat: 45.5237, lon: -73.4219 };
const { east, north, toPoint } = planeAt(PADDOCK);

type Spot = [x: number, y: number];

/** `metres` driven at 36 km/h along `route`, at 5 Hz, with fixes that drift by 2 m. */
function drive(route: (driven: number) => Spot, metres: number) {
  const track = emptyTrack();
  for (let i = 0; i * 2 <= metres; i++) {
    const [x, y] = route(i * 2);
    const fix = toPoint(x + 2 * Math.sin(i / 17), y + 2 * Math.cos(i / 23));
    addFix(track, { ...fix, time: i / 5, speed: 36 });
  }
  return track;
}

/** A straight of 120 m centred on the paddock, and half a circle back to its start. */
const LAP = 120 + 60 * Math.PI;
function circuit(driven: number): Spot {
  const at = driven % LAP;
  if (at < 120) return [at - 60, 0];
  return [60 * Math.cos((at - 120) / 60), 60 * Math.sin((at - 120) / 60)];
}

/** Up and down a strip of 150 m, turning around in 6 m at each end. */
function strip(driven: number): Spot {
  const at = driven % 320;
  if (at < 150) return [at, 0];
  if (at < 160) return [150, ((at - 150) / 10) * 6];
  if (at < 310) return [310 - at, 6];
  return [0, 6 - ((at - 310) / 10) * 6];
}

/** A straight of 60 m, then half a circle back to its start, on one side and then on the other. */
function leftThenRight(driven: number): Spot {
  const round = 60 + 30 * Math.PI;
  const at = driven % round;
  if (at < 60) return [at, 0];
  const side = Math.floor(driven / round) % 2 === 0 ? 1 : -1;
  return [30 + 30 * Math.cos((at - 60) / 30), side * 30 * Math.sin((at - 60) / 30)];
}

test("puts the start line across the straight, wherever the run starts", () => {
  for (const start of [0, 70, 200]) {
    const line = findStartLine(drive((driven) => circuit(start + driven), 5 * LAP));
    expect(line && Math.hypot(east(line.lon), north(line.lat))).toBeLessThan(6);
  }
});

test("finds none in a run that is not made of laps", () => {
  const straight = drive((driven) => [driven, 0], 300);
  const upAndDown = drive(strip, 2000);
  const oneLap = drive(circuit, 1.5 * LAP);
  const bothSides = drive(leftThenRight, 2000);
  const parked = drive((driven) => [5 * Math.sin(driven), 5 * Math.cos(driven / 3)], 3000);
  for (const track of [straight, upAndDown, oneLap, bothSides, parked, emptyTrack()]) {
    expect(findStartLine(track)).toBeNull();
  }
});
