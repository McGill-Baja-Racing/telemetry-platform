export const MAX_SPAN_SECONDS = 2;

/** uPlot draws across `undefined` and leaves a gap at `null`. */
export function withGaps(time: number[], values: (number | null)[], maxSpan = MAX_SPAN_SECONDS) {
  const drawn: (number | null | undefined)[] = [...values];
  let previous = -1;
  for (let i = 0; i < values.length; i++) {
    if (values[i] === null) continue;
    if (previous >= 0 && time[i] - time[previous] <= maxSpan) {
      drawn.fill(undefined, previous + 1, i);
    }
    previous = i;
  }
  return drawn;
}

/** Null after a silence longer than `maxSpan`. */
export function lastValue(
  time: number[],
  values: (number | null)[],
  index: number,
  maxSpan = MAX_SPAN_SECONDS,
) {
  for (let i = index; i >= 0 && time[index] - time[i] <= maxSpan; i--) {
    if (values[i] !== null) return values[i];
  }
  return null;
}
