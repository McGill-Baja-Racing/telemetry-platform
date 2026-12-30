import { findRunLaps } from "../recordings/circuit.ts";
import { DRIVING_SPEED, type findLaps, gateAt, readTrack } from "../recordings/track.ts";
import { readSkipped, readTracks } from "../tracks/routes.ts";

export type Per = "lap" | "sector";

type Laps = ReturnType<typeof findLaps>["laps"];
/** In seconds from the start of the run. */
type Part = { from: number; to?: number };

/** In seconds: a page's address keeps no more of a lap's times. */
const MS = 0.001;

/**
 * Those whole in `part`. `place` is the lap's number, then the sector's, `skipped` has a moment
 * inside each lap left out, and `range` is null where the car missed a sector line.
 */
export function rowsOf(laps: Laps, skipped: number[], per: Per, { from, to }: Part) {
  return laps.flatMap((lap, i) => {
    const whole: [number, number] = [lap.start, lap.end];
    const leftOut = skipped.some((at) => lap.start <= at && at < lap.end);
    return (per === "lap" ? [whole] : lap.sectors).flatMap((range, sector) => {
      const [start, end] = range ?? whole;
      if (from - start >= MS || (to !== undefined && end - to >= MS)) return [];
      return [{ place: per === "lap" ? [i + 1] : [i + 1, sector + 1], leftOut, range }];
    });
  });
}

export async function readLapRows(run: { id: number; startMs: number }, per: Per, part: Part) {
  const track = await readTrack(run.id, run.startMs);
  // A parked car's fixes wander, back and forth over a start line.
  if (!track.speed.some((speed) => speed >= DRIVING_SPEED)) return [];
  const placed = (await readTracks()).find(({ lines }) => gateAt(track, lines[0]));
  const { laps } = await findRunLaps(track, placed?.lines ?? []);
  return rowsOf(laps, (await readSkipped())[run.id] ?? [], per, part);
}

/** In seconds, with the digits of the run's page, which cuts a lap's time and rounds a sector's. */
export function shownTime([start, end]: [number, number], per: Per) {
  if (per === "sector") return Number((end - start).toFixed(1));
  return Math.floor(Math.round((end - start) * 1000) / 100) / 10;
}

/** Such as "1:11.8". */
export function clockTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
}
