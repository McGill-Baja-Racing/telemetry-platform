/** One line on a chart. `color` is a colour token, such as "axis-x". A null value leaves a gap. */
export type ChartSeries = { label: string; color: string; values: (number | null)[] };

/**
 * How a chart is drawn: a y axis set by hand, its smoothing in seconds, and whether it shows the
 * frequencies in the range rather than the values over time.
 */
export type ChartSettings = { y?: [number, number]; smoothing?: number; frequency?: boolean };
