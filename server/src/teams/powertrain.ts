import { isDriving, middle, quantile, type Range, type Second } from "./seconds.ts";

/** Road speeds the ratio is read at, in km/h, with the seconds within `BAND` of them. */
const SPEEDS = [20, 30, 40];
const BAND = 2.5;
/** Fewer seconds than this do not tell a usual value. */
const FEWEST = 3;

/**
 * The speed of a shaft over a second when it stayed about the same, else undefined. This leaves out
 * the zeros and the peaks the engine node sends for a moment while the engine runs.
 */
function steady(range: Range | undefined) {
  return range && range.min > 0 && range.max <= 1.25 * range.min ? middle(range) : undefined;
}

function engineOf(seconds: Second[]) {
  const from = (["aim", "engine"] as const).find((key) =>
    seconds.some((second) => steady(second[key]) !== undefined),
  );
  const steadied = seconds.flatMap((second) => (from ? (steady(second[from]) ?? []) : []));
  const speeds = steadied.length < FEWEST ? [] : steadied;
  return {
    engineFrom: from ?? null,
    engine: quantile(speeds, 0.5),
    engineLow: quantile(speeds, 0.1),
    engineHigh: quantile(speeds, 0.9),
  };
}

/** Engine turns for one of the gearbox bearing at each of `SPEEDS`, or null with too few seconds. */
function ratiosOf(seconds: Second[], from: "aim" | "engine" | null) {
  return SPEEDS.map((at) => {
    const ratios = seconds.flatMap(({ speed, bearing, ...second }) => {
      if (!speed || !from || Math.abs(middle(speed) - at) > BAND) return [];
      const [engine, gearbox] = [steady(second[from]), steady(bearing)];
      return engine && gearbox ? engine / gearbox : [];
    });
    return ratios.length < FEWEST ? null : quantile(ratios, 0.5);
  });
}

function summaryOf(seconds: Second[]) {
  const engine = engineOf(seconds);
  return { ...engine, ratios: ratiosOf(seconds, engine.engineFrom) };
}

/** How the engine and the CVT ran while driving, in each run and over the day. */
export function gearingOf(seconds: Second[]) {
  const runs = [...Map.groupBy(seconds.filter(isDriving), ({ run }) => run)]
    .map(([run, list]) => ({ run, ...summaryOf(list) }))
    .filter(({ engine }) => engine !== null);
  return { speeds: SPEEDS, runs };
}
