import { type Fixes, type Point, trackExtent } from "./run.ts";

/** Map units across: a track is drawn in these, whatever the size of the map on screen. */
export const WIDTH = 1000;
const PAD = 40;
const FILL_HEIGHT = 620;
const ROOM = 1.5;
/** Another recording starts over: its track is not drawn at the scale of the last one. */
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

/** The map of a whole track, as high as the track asks for. */
export function fittedFrame(fixes: Fixes): Frame {
  const { south, north, west, shrink, size } = trackExtent(fixes);
  const scale = (WIDTH - 2 * PAD) / size;
  const height = Math.min(Math.max((north - south) * scale + 2 * PAD, 300), 1400);
  return { north, west, shrink, scale, height };
}

/**
 * The map of a track that grows: `held`, the one before, for as long as the track stays on it, then
 * one with room around the track. It is always as high.
 */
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
