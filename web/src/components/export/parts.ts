import { formatClock, formatDays, formatLap, localDay, shortDay } from "../../format.ts";
import type { Range } from "../chart/view.ts";
import { rangeQuery } from "../run/queries.ts";
import { bestLap, durationOf, type Lap, partLabel } from "../run/run.ts";
import type { Option } from "../ui/types.ts";

type Run = {
  id: number;
  name: string;
  startedAt: string;
  endedAt: string;
  gpsTime: boolean;
  archived: boolean;
};

/** What a file can hold: whole `runs`, or a `range` of one, in seconds from its start. */
export type Part = Option & { group?: string; runs: Run[]; range: Range | null };

/** The value of the part of a run that `range` is, the same for a lap picked or zoomed on. */
export function partKey(range: Range | null) {
  return range ? Object.values(rangeQuery(range)).join("-") : "whole";
}

/**
 * The parts of `run` to choose from: all of it, the range its page `shown`, the day it was driven,
 * and its laps.
 */
export function partsOf(run: Run, others: Run[], laps: Lap[], shown: Range | null): Part[] {
  const partOf = (label: string, range: Range | null, aside?: string): Part => ({
    label,
    value: partKey(range),
    aside,
    runs: [run],
    range,
  });
  const best = bestLap(laps);
  const lapParts = laps.map((lap, i) => {
    const label = lap === best ? `Lap ${i + 1}, the best` : `Lap ${i + 1}`;
    const time = formatLap(lap.end - lap.start);
    return { ...partOf(label, [lap.start, lap.end], time), group: "Laps" };
  });
  const parts = [partOf("Whole run", null, formatClock(durationOf(run), false))];
  if (shown && !lapParts.some(({ value }) => value === partKey(shown)))
    parts.push(partOf(partLabel(laps, shown), shown));
  const day = localDay(run.startedAt);
  const dayRuns = others.filter(
    (other) => !other.archived && other.gpsTime && localDay(other.startedAt) === day,
  );
  if (run.gpsTime && dayRuns.length > 1) {
    const label = `${shortDay(day)}, all ${dayRuns.length} runs`;
    parts.push({ label, value: "day", runs: dayRuns, range: null });
  }
  return [...parts, ...lapParts];
}

/** How many rows a file has with `hz` of them a second: one at the start of each part, then on. */
export function rowsAt(hz: number, { runs, range }: Pick<Part, "runs" | "range">) {
  return runs.reduce((sum, run) => {
    const seconds = range ? range[1] - range[0] : durationOf(run);
    return sum + Math.floor((Math.round(seconds * 1000) * hz) / 1000) + 1;
  }, 0);
}

/** Several runs in a few words, such as "3, Nov 1 – 8, 2026", or without the days nobody knows. */
export function runsText(runs: Run[]) {
  if (!runs.every((run) => run.gpsTime)) return String(runs.length);
  const days = runs.map((run) => localDay(run.startedAt)).sort();
  return `${runs.length}, ${formatDays([days[0], days[days.length - 1]])}`;
}
