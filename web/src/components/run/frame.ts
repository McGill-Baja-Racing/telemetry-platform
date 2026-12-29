import { type Fixes, type Point, trackExtent } from "./run.ts";

/** In map units, not screen pixels. */
export const WIDTH = 1000;
const PAD = 40;
const FILL_HEIGHT = 620;
const ROOM = 1.5;
/** A new recording must not keep the scale of a much larger track. */
const TOO_WIDE = 3;
const SMALLEST_DEGREES = 0.0009;

/** `scale` is in map units per degree of latitude, `shrink` applies to longitude. */
export type Frame = { north: number; west: number; shrink: number; scale: number; height: number };

export function toMap({ north, west, shrink, scale }: Frame, { lat, lon }: Point) {
  return [PAD + (lon - west) * shrink * scale, PAD + (north - lat) * scale];
}

export function fromMap({ north, west, shrink, scale }: Frame, x: number, y: number): Point {
  return { lat: north - (y - PAD) / scale, lon: west + (x - PAD) / (shrink * scale) };
}

export function fittedFrame(fixes: Fixes): Frame {
  const { south, north, west, shrink, size } = trackExtent(fixes);
  const scale = (WIDTH - 2 * PAD) / size;
  const height = Math.min(Math.max((north - south) * scale + 2 * PAD, 300), 1400);
  return { north, west, shrink, scale, height };
}

export function heldFrame(fixes: Fixes, held?: Frame): Frame {
  const { south, north, west, east, shrink } = trackExtent(fixes);
  const across = Math.max((east - west) * shrink, SMALLEST_DEGREES);
  const down = Math.max(north - south, SMALLEST_DEGREES);
  const room = held ? ROOM : 1;
  const scale = Math.min((WIDTH - 2 * PAD) / across, (FILL_HEIGHT - 2 * PAD) / down) / room;
  if (held && scale < held.scale * TOO_WIDE) {
    const [left, top] = toMap(held, { lat: north, lon: west });
    const [right, bottom] = toMap(held, { lat: south, lon: east });
    const isOnMap =
      left >= PAD && top >= PAD && right <= WIDTH - PAD && bottom <= FILL_HEIGHT - PAD;
    if (isOnMap) return held;
  }
  return {
    shrink,
    scale,
    height: FILL_HEIGHT,
    north: (south + north) / 2 + (FILL_HEIGHT / 2 - PAD) / scale,
    west: (west + east) / 2 - (WIDTH / 2 - PAD) / (shrink * scale),
  };
}
