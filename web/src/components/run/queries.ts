import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { client, useSend } from "../../api.ts";
import { loadedRange, type Range } from "../chart/view.ts";
import { useLaps } from "./laps.ts";
import { hasDriven } from "./run.ts";

const runApi = client.api.recordings[":id"];

type Param = { id: string };

/** Every run, newest first, read again on coming back: another computer may have added some. */
export function useRecordings() {
  return useQuery({
    queryKey: ["recordings"],
    queryFn: () => parseResponse(client.api.recordings.$get()),
    staleTime: 0,
  });
}

/** Takes runs out of every list for the whole team, or back in. Nothing of them is deleted. */
export function useArchive() {
  return useSend(
    (json: { runs: number[]; archived: boolean }) =>
      parseResponse(client.api.recordings.archived.$put({ json })),
    ["recordings", "recording", "team-runs", "diagnostics"],
  );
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

const AROUND = 5;

/** A run's page a few seconds around a moment, or showing all of it without `from` and `to`. */
export function momentLink({
  run,
  from,
  to,
}: {
  run: number | string;
  from?: number;
  to?: number;
}) {
  const whole = from === undefined || to === undefined;
  return runLink(run, whole ? null : [Math.max(from - AROUND, 0), to + AROUND]);
}

/** Seconds to the millisecond, as the address and the API take them. */
export function secondsParam(seconds: number) {
  return String(Math.round(seconds * 1000) / 1000);
}

/** `range` in seconds from the start of the run, as the address and the API take it. */
export function rangeQuery(range: Range | null) {
  return range ? { from: secondsParam(range[0]), to: secondsParam(range[1]) } : {};
}

/**
 * Asks the server for about `points` values of each signal of `names`, over `range` in seconds of
 * the run, or all of it when null. In a component, `useSamples` also caches them and loads ahead.
 */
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
