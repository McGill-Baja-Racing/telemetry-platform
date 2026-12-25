/** In the units of the x axis: seconds, or metres on a distance axis. */
export type Range = [number, number];

type Wheel = Pick<
  WheelEvent,
  "deltaX" | "deltaY" | "deltaMode" | "ctrlKey" | "metaKey" | "shiftKey"
>;

/** `at` goes from 0 to 1 across the element's `width` px. */
export type Place = { at: number; width: number; axis: Range };

/** The address keeps seconds to the millisecond. */
export const MS = 0.001;

/** Whether two ranges are the same to the millisecond. */
export function sameRange(a: Range | null, b: Range | null) {
  if (!a || !b) return a === b;
  return Math.abs(a[0] - b[0]) < MS && Math.abs(a[1] - b[1]) < MS;
}

/** The index of the last of the sorted `times` at or before `seconds`, or 0. */
export function indexAt(times: number[], seconds: number) {
  let found = 0;
  let low = 0;
  let high = times.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (times[middle] <= seconds) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function within(from: number, span: number, [low, high]: Range, minSpan: number): Range {
  const width = Math.min(Math.max(span, minSpan), high - low);
  const start = Math.min(Math.max(from, low), high - width);
  return [start, start + width];
}

/** `view` made `factor` times as wide, with `at` staying where it is on screen. */
export function zoomAround(
  view: Range,
  at: number,
  factor: number,
  bounds: Range,
  minSpan: number,
) {
  const [from, to] = view;
  const span = Math.max((to - from) * factor, minSpan);
  return within(at - ((at - from) / (to - from)) * span, span, bounds, minSpan);
}

/** Moves the view by `by` seconds, stopping at `bounds`. It keeps its length. */
export function panBy([from, to]: Range, by: number, bounds: Range): Range {
  return within(from + by, to - from, bounds, 0);
}

/**
 * The view that keeps what was under the fingers under them, as they move from `start` to `now`,
 * their places across the element from 0 to 1: one finger pans, two pinch.
 */
export function touchView(
  view: Range,
  start: number[],
  now: number[],
  bounds: Range,
  minSpan: number,
) {
  const middle = (places: number[]) => places.reduce((sum, at) => sum + at, 0) / places.length;
  const gap = (places: number[]) => Math.abs(places[0] - (places[1] ?? places[0]));
  const span = view[1] - view[0];
  const factor = gap(start) > 0 && gap(now) > 0 ? gap(start) / gap(now) : 1;
  const width = Math.min(Math.max(span * factor, minSpan), bounds[1] - bounds[0]);
  return within(view[0] + middle(start) * span - middle(now) * width, width, bounds, minSpan);
}

/**
 * ⌘, Ctrl or a pinch zoom around the pointer, Shift or a sideways swipe pan. Null for a plain
 * scroll, which stays the page's.
 */
export function wheelView(event: Wheel, place: Place, view: Range, bounds: Range, minSpan: number) {
  // 1 is `WheelEvent.DOM_DELTA_LINE`, which tests in Node cannot read.
  const pixels = event.deltaMode === 1 ? 16 : 1;
  const { at, width, axis } = place;
  if (event.ctrlKey || event.metaKey) {
    // A mouse wheel notch (100 px in Chrome) zooms by √2; a pinch sends many small deltas.
    const factor = 2 ** Math.min(Math.max(event.deltaY * pixels * 0.01, -0.5), 0.5);
    return zoomAround(view, axis[0] + at * (axis[1] - axis[0]), factor, bounds, minSpan);
  }
  const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : 0;
  const delta = (event.shiftKey ? event.deltaX || event.deltaY : sideways) * pixels;
  if (delta === 0) return null;
  return panBy(view, (delta / width) * (axis[1] - axis[0]), bounds);
}

/**
 * The range to load to show `view`: `loaded` while it holds `view` in enough detail, or else `view`
 * with its width again on each side, so that panning shows data at once.
 */
export function loadedRange(view: Range, loaded: Range | undefined, bounds: Range): Range {
  const span = view[1] - view[0];
  const holds = loaded && loaded[0] <= view[0] && view[1] <= loaded[1];
  if (holds && loaded[1] - loaded[0] <= 4 * span) return loaded;
  return [Math.max(view[0] - span, bounds[0]), Math.min(view[1] + span, bounds[1])];
}
