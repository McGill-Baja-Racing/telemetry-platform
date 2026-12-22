import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { createSharedComposable, useLocalStorage } from "@vueuse/core";
import { parseResponse } from "hono/client";
import { type ComputedRef, computed, type MaybeRefOrGetter, toValue } from "vue";
import { client } from "../../api.ts";
import { loadedRange, type Range } from "../chart/view.ts";
import { hasDriven, isOnTrack, type Lap, lapAt, type Point, type Track } from "./run.ts";

const runApi = client.api.recordings[":id"];

type Param = { id: string };

/**
 * A line across the track where `sector` starts, `distance` metres into the lap. `line` is its
 * place among the lines of `useLaps`.
 */
export type Gate = { line: number; sector: number; distance: number; gate: Point[] };

/** Every run, newest first, read again on coming back: another computer may have added some. */
export function useRecordings() {
  return useQuery({
    queryKey: ["recordings"],
    queryFn: () => parseResponse(client.api.recordings.$get()),
    staleTime: 0,
  });
}

/** The laps of a run between `lines`: the start line, then the sector lines. */
export function readLaps(param: Param, lines: Point[]) {
  const query = { lines: lines.map(({ lat, lon }) => `${lat},${lon}`).join(";") };
  return parseResponse(runApi.laps.$get({ param, query }));
}

/** The skipped laps of each run, as a moment in each: a lap keeps its mark when a line moves. */
export const useSkips = createSharedComposable(() =>
  useLocalStorage<Record<string, number[]>>("skipped-laps", {}),
);

/** The laps, with whether each has one of the `skips` moments. */
export function markSkipped(laps: Omit<Lap, "skipped">[], skips: number[]): Lap[] {
  const indexes = skips.map((at) => lapAt(laps, at));
  return laps.map((lap, i) => ({ ...lap, skipped: indexes.includes(i) }));
}

/** A run, its GPS track and its laps. Nothing loads while `id` is undefined. */
export function useRun(id: MaybeRefOrGetter<string | undefined>) {
  const param = computed(() => ({ id: toValue(id) ?? "" }));
  const picked = computed(() => toValue(id) !== undefined);

  const run = useQuery({
    queryKey: ["recording", param],
    queryFn: () => parseResponse(runApi.$get({ param: param.value })),
    enabled: picked,
  });
  const track = useQuery({
    queryKey: ["track", param],
    queryFn: () => parseResponse(runApi.track.$get({ param: param.value })),
    enabled: picked,
  });
  const driven = computed(() =>
    track.data.value && hasDriven(track.data.value) ? track.data.value : undefined,
  );
  const hasTrack = computed(() => driven.value !== undefined);
  /** Metres, and none for a parked car: its wandering fixes add up to hundreds of them. */
  const distance = computed(() => driven.value?.distance.at(-1));

  return { param, run, track, hasTrack, distance, ...useLaps(param, driven) };
}

/** The laps of a run between the lines placed on its track, and the ones left out of the bests. */
function useLaps(param: ComputedRef<Param>, track: ComputedRef<Track | undefined>) {
  /** The lines of every track driven, each found again by its start line. */
  const tracks = useLocalStorage<Point[][]>("track-lines", []);
  const own = computed(() => {
    const fixes = track.value;
    return fixes ? tracks.value.findIndex(([start]) => isOnTrack(fixes, start)) : -1;
  });
  /**
   * The start line, then the sector lines, each as a point of the track. Every run on the same
   * track shares them.
   */
  const lines = computed({
    get: () => tracks.value[own.value] ?? [],
    set: (next) => {
      tracks.value = own.value < 0 ? [...tracks.value, next] : tracks.value.with(own.value, next);
    },
  });
  function place(line: number, point: Point) {
    // Until the laps are read, the map does not show the lines there already are.
    if (lines.value.length > 0 && !lapQuery.data.value) return;
    const next = [...lines.value];
    next[line] = point;
    lines.value = next;
  }
  const lapQuery = useQuery({
    queryKey: ["laps", param, lines],
    queryFn: () => readLaps(param.value, lines.value),
    enabled: computed(() => lines.value.length > 0),
    // The lines stay on the map, and keep the focus, while one of them moves.
    placeholderData: (previous, query) =>
      (query?.queryKey[1] as Param | undefined)?.id === param.value.id ? previous : undefined,
  });
  /** What the map draws: the start line, then where each next sector starts. */
  const gates = computed((): Gate[] => {
    const found = lapQuery.data.value;
    if (!found?.gate) return [];
    const sectors = found.sectors.map((sector, i) => ({ ...sector, sector: i + 2 }));
    return [{ line: 0, sector: 1, distance: 0, gate: found.gate }, ...sectors];
  });

  const skips = useSkips();
  const skipped = computed(() => skips.value[param.value.id] ?? []);
  const laps = computed(() => markSkipped(lapQuery.data.value?.laps ?? [], skipped.value));
  /** Leaves a lap out of the best times, or counts it again. */
  function toggleLap(lap: Lap) {
    const others = skipped.value.filter((at) => at < lap.start || at >= lap.end);
    const next = lap.skipped ? others : [...others, (lap.start + lap.end) / 2];
    skips.value = { ...skips.value, [param.value.id]: next };
  }

  return { lines, place, lapQuery, gates, laps, toggleLap };
}

/** About one point per pixel of `width`, in steps, so that resizing the window rarely reloads. */
export function pointsFor(width: number) {
  return Math.min(Math.max(Math.round(width / 200) * 200, 200), 4000);
}

/** A comma-separated list from the address, such as `?runs=20,21`. */
export function listParam(value: unknown) {
  return typeof value === "string" ? value.split(",") : [];
}

/** A part of a run from the address, `?from=512&to=601` in seconds, or null for the whole run. */
export function rangeParam(from: unknown, to: unknown): [number, number] | null {
  const range: [number, number] = [Number(from), Number(to)];
  return range[1] > range[0] ? range : null;
}

/** A run's page, showing `range` in seconds from its start, or the whole run. */
export function runLink(id: number | string, range: Range | null) {
  return { path: `/runs/${id}`, query: rangeQuery(range) };
}

/** Seconds to the millisecond, as the address and the API take them. */
export function secondsParam(seconds: number) {
  return String(Math.round(seconds * 1000) / 1000);
}

/** `range` in seconds from the start of the run, as the address and the API take it. */
export function rangeQuery(range: Range | null) {
  return range ? { from: secondsParam(range[0]), to: secondsParam(range[1]) } : {};
}

export function readSamples(param: Param, names: string[], points: number, range: Range | null) {
  const query = { signals: names.join(","), points: String(points), ...rangeQuery(range) };
  return parseResponse(runApi.samples.$get({ param, query }));
}

type Load = { id: string; perView: number; range: Range; points: number };

/**
 * The samples of `names` for charts `width` px wide that show `range` of the run, or all of it when
 * null. Loads around it (see `loadedRange`), with the same detail per pixel.
 */
export function useSamples(options: {
  param: MaybeRefOrGetter<Param>;
  names: MaybeRefOrGetter<string[]>;
  range: MaybeRefOrGetter<Range | null>;
  width: MaybeRefOrGetter<number>;
  duration: MaybeRefOrGetter<number>;
}) {
  const param = computed(() => toValue(options.param));
  const names = computed(() => toValue(options.names));
  const load = computed<Load | undefined>((previous) => {
    const { id } = param.value;
    const [duration, width] = [toValue(options.duration), toValue(options.width)];
    if (duration <= 0 || width <= 0) return undefined;
    const view = toValue(options.range) ?? [0, duration];
    const perView = pointsFor(width);
    const kept = previous?.id === id && previous.perView === perView ? previous.range : undefined;
    const range = loadedRange(view, kept, [0, duration]);
    if (previous && range === kept) return previous;
    const share = (range[1] - range[0]) / (view[1] - view[0]);
    return { id, perView, range, points: Math.min(Math.round(perView * share), 10_000) };
  });
  return useQuery({
    queryKey: ["samples", param, names, load],
    queryFn: () => {
      const { points, range } = load.value as Load;
      return readSamples(param.value, names.value, points, range);
    },
    enabled: computed(() => names.value.length > 0 && load.value !== undefined),
    placeholderData: keepPreviousData,
  });
}

export function readStats(param: Param, names: string[], range: Range | null) {
  const query = { signals: names.join(","), ...rangeQuery(range) };
  return parseResponse(runApi.stats.$get({ param, query }));
}
