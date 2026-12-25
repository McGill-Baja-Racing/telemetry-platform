import { quantile } from "../math.ts";
import { isDriving, middle, type Range, type Second } from "./seconds.ts";

const SPEEDS_KMH = [20, 30, 40];
const BAND = 2.5;
const FEWEST = 3;

/** Leaves out the zeros and the peaks the engine node sends for a moment while the engine runs. */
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

function ratiosOf(seconds: Second[], from: "aim" | "engine" | null) {
  return SPEEDS_KMH.map((at) => {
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
  return { speeds: SPEEDS_KMH, runs };
}
