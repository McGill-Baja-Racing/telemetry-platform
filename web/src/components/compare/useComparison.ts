import { useQuery } from "@tanstack/vue-query";
import { computed, type MaybeRefOrGetter, reactive, toValue } from "vue";
import { readSamples, readStats, useRun } from "../run/queries.ts";
import { bestLap, durationOf, type Lap, movedAt } from "../run/run.ts";
import type { LapData } from "./align.ts";

/** A whole run is longer than a lap, and its charts zoom into what is loaded. */
const WHOLE_POINTS = 4000;

/** Lap `number` from 1, or else the best lap that is not `taken`. */
function pickLap(laps: Lap[], number: number | undefined, taken: Lap | undefined) {
  if (number !== undefined) return laps[number - 1];
  return bestLap(laps.filter((lap) => lap.start !== taken?.start)) ?? bestLap(laps) ?? laps[0];
}

/** Why a run has no lap to compare. */
function whyNoLap(loaded: ReturnType<typeof useRun>, lap: Lap | undefined, number?: number) {
  if (loaded.track.data.value && !loaded.hasTrack.value) {
    return "No GPS track of the car moving, so no laps";
  }
  const found = loaded.lapQuery.data.value;
  if (!found?.gate || lap) return undefined;
  return found.laps.length === 0
    ? "No full lap from the start line"
    : `This run has no lap ${number}`;
}

type Side = {
  id: MaybeRefOrGetter<string | undefined>;
  number: MaybeRefOrGetter<number | undefined>;
  taken?: MaybeRefOrGetter<Lap | undefined>;
};

/** A run to compare, and the lap of it: its `number` from 1, or else the best one not `taken`. */
function useSide(side: Side) {
  const loaded = useRun(side.id);
  const lap = computed(() => pickLap(loaded.laps.value, toValue(side.number), toValue(side.taken)));
  /** Whether it is known what laps the run has. */
  const settled = computed(
    () => !!loaded.run.data.value && !!loaded.track.data.value && loaded.lapsRead.value,
  );
  return { id: computed(() => toValue(side.id)), number: side.number, loaded, lap, settled };
}

/** The part of a run compared, as a lap: its lap, or all of it from when the car moves. */
function partOf({ loaded, lap }: ReturnType<typeof useSide>, whole: boolean): Lap | undefined {
  if (!whole) return lap.value;
  const run = loaded.run.data.value;
  const track = loaded.track.data.value;
  if (!run || !track) return undefined;
  const moved = loaded.hasTrack.value;
  const start = moved ? movedAt(track) : 0;
  const before = track.distance[track.time.indexOf(start)] ?? 0;
  const distance = moved ? (loaded.distance.value ?? 0) - before : 0;
  return { start, end: durationOf(run), distance, splits: [] };
}

type Shown = {
  whole: MaybeRefOrGetter<boolean>;
  signals: MaybeRefOrGetter<string[]>;
  points: MaybeRefOrGetter<number>;
};

/** The samples and stats of the part of a run compared. */
function useReadings(
  side: ReturnType<typeof useSide>,
  part: MaybeRefOrGetter<Lap | undefined>,
  { whole, signals, points }: Shown,
) {
  const { param } = side.loaded;
  const range = computed((): [number, number] | null => {
    const shown = toValue(part);
    // All of it: a run of one sample has no range to ask for.
    if (!shown || (toValue(whole) && shown.start === 0)) return null;
    return [shown.start, shown.end];
  });
  const names = computed(() => toValue(signals));
  const count = computed(() => (toValue(whole) ? WHOLE_POINTS : toValue(points)));
  const enabled = computed(() => toValue(part) !== undefined && names.value.length > 0);
  const samples = useQuery({
    queryKey: ["samples", param, names, range, count],
    queryFn: () => readSamples(param.value, names.value, count.value, range.value),
    enabled: computed(() => enabled.value && count.value > 0),
  });
  const stats = useQuery({
    queryKey: ["stats", param, names, range],
    queryFn: () => readStats(param.value, names.value, range.value),
    enabled,
  });
  return { samples, stats };
}

/** What to show of a side: the samples and stats of its lap, or of its whole run. */
function useCompared(side: ReturnType<typeof useSide>, shown: Shown) {
  const { loaded, lap, settled } = side;
  const { laps } = loaded;
  const part = computed(() => partOf(side, toValue(shown.whole)));
  const { samples, stats } = useReadings(side, part, shown);

  const failed = computed(() =>
    [loaded.run, loaded.track, loaded.lapQuery, samples, stats].some((query) => query.error.value),
  );
  const problem = computed(() =>
    failed.value
      ? "This run could not be loaded"
      : whyNoLap(loaded, lap.value, toValue(side.number)),
  );

  const data = computed((): LapData | undefined => {
    const track = loaded.track.data.value;
    const loadedSamples = samples.data.value;
    if (!part.value || !track || !loadedSamples) return undefined;
    return { lap: part.value, track, samples: loadedSamples, whole: toValue(shown.whole) };
  });

  /** The run's track, while it has no start line. */
  const unlined = computed(() =>
    loaded.hasTrack.value && loaded.lines.value.length === 0 ? loaded.track.data.value : undefined,
  );

  return reactive({
    id: side.id,
    run: computed(() => loaded.run.data.value),
    laps,
    lap,
    number: computed(() => (lap.value ? laps.value.indexOf(lap.value) + 1 : undefined)),
    /** Metres driven, none for a car that did not move. */
    distance: loaded.distance,
    stats: computed(() => stats.data.value),
    data,
    ready: computed(() => settled.value && !failed.value),
    problem,
    unlined,
    place: loaded.place,
    linesFailure: loaded.linesFailure,
  });
}

/**
 * The two sides of a comparison. They show a lap each, or their whole runs when one of them has no
 * lap: its run has no track, or no start line yet.
 */
export function useComparison(options: {
  ids: MaybeRefOrGetter<(string | undefined)[]>;
  numbers: MaybeRefOrGetter<(number | undefined)[]>;
  signals: MaybeRefOrGetter<string[]>;
  points: MaybeRefOrGetter<number>;
}) {
  const first = useSide({
    id: () => toValue(options.ids)[0],
    number: () => toValue(options.numbers)[0],
  });
  const second = useSide({
    id: () => toValue(options.ids)[1],
    number: () => toValue(options.numbers)[1],
    taken: () => (first.id.value === toValue(options.ids)[1] ? first.lap.value : undefined),
  });
  const whole = computed(
    () => first.settled.value && second.settled.value && !(first.lap.value && second.lap.value),
  );
  const shown = { whole, signals: options.signals, points: options.points };
  return { sides: [useCompared(first, shown), useCompared(second, shown)], whole };
}
