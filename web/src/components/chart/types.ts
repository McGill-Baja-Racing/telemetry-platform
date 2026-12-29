/** `color` is a colour token such as "axis-x"; a null value is a gap. */
export type ChartSeries = { label: string; color: string; values: (number | null)[] };

/** `smoothing` is in seconds. */
export type ChartSettings = { y?: [number, number]; smoothing?: number; frequency?: boolean };
