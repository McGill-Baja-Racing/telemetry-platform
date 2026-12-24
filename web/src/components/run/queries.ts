import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { type ComputedRef, computed, type MaybeRefOrGetter, toValue } from "vue";
import { client, useSend } from "../../api.ts";
import { loadedRange, type Range } from "../chart/view.ts";
import { bringOver, keptInBrowser } from "./bringOver.ts";
import { hasDriven, isOnTrack, type Lap, lapAt, type Point, type Track, trackOf } from "./run.ts";

const runApi = client.api.recordings[":id"];
const tracksApi = client.api.tracks;

type Param = { id: string };

/**
 * A line across the track where `sector` starts, `distance` metres into the lap. `line` is its
 * place among the lines of `useLaps`, and `auto` says that it was found, not placed by someone.
 */
export type Gate = {
  line: number;
  sector: number;
  distance: number;
  gate: Point[];
  auto?: boolean;
};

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

/**
 * The laps of a run between `lines`: the start line, then the sector lines. Without one on its
 * track, they start at a line found there, if the run is made of laps.
 */
export function readLaps(param: Param, lines: Point[]) {
  const query = { lines: lines.map(({ lat, lon }) => `${lat},${lon}`).join(";") };
  return parseResponse(runApi.laps.$get({ param, query }));
}

type SharedLaps = {
  tracks: { id?: number; lines: Point[] }[];
  skipped: Record<string, number[]>;
};

/** Gives the server what this browser still keeps, then reads what the team shares. */
async function readSharedLaps() {
  // Tried again at the next read when it fails: the browser keeps them until then.
  await bringOver(localStorage, (json) => parseResponse(tracksApi.browser.$post({ json }))).catch(
    () => {},
  );
  return parseResponse(tracksApi.$get());
}

/**
 * The lines of each track and the skipped laps of each run, as a moment in each, which the team
 * shares, and the ways to change them. `shared` is undefined until read.
 */
export function useSharedLaps() {
  const key = "shared-laps";
  const { data, error } = useQuery({
    queryKey: [key],
    queryFn: readSharedLaps,
    staleTime: 0,
    retry: 1,
  });
  const shared = computed((): SharedLaps | undefined => {
    if (data.value) return data.value;
    if (!error.value) return undefined;
    // A server without the tables yet: the browser still shows what it kept.
    const { tracks, skipped } = keptInBrowser(localStorage);
    return { tracks: tracks.map((lines) => ({ lines })), skipped };
  });
  const saveLines = useSend(
    async ({ id, lines }: { id?: number; lines: Point[] }) => {
      if (id === undefined) return parseResponse(tracksApi.$post({ json: { lines } }));
      return parseResponse(tracksApi[":id"].$put({ param: { id: String(id) }, json: { lines } }));
    },
    [key],
  );
  const saveSkip = useSend(
    ({ id, ...json }: { id: string; from: number; to: number; skipped: boolean }) =>
      parseResponse(tracksApi.skipped[":id"].$put({ param: { id }, json })),
    [key],
  );
  const failure = computed(() => {
    if (error.value) return "The team's lines could not be read";
    const refused = saveLines.error.value ?? saveSkip.error.value;
    return refused ? "The team's lines were not saved" : null;
  });
  return { shared, saveLines, saveSkip, failure };
}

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

/** What the map draws: the start line, then where each next sector starts. */
function gatesOf(found: Awaited<ReturnType<typeof readLaps>> | undefined, auto: boolean): Gate[] {
  if (!found?.gate) return [];
  const sectors = found.sectors.map((sector, i) => ({ ...sector, sector: i + 2 }));
  return [{ line: 0, sector: 1, distance: 0, gate: found.gate, auto }, ...sectors];
}

/**
 * The start line, then the sector lines of the track driven, each as a point of it. Every run on the
 * same track shares them. While they are saved, the ones just placed.
 */
function usePlacedLines(
  track: ComputedRef<Track | undefined>,
  { shared, saveLines }: ReturnType<typeof useSharedLaps>,
) {
  const own = computed(() => track.value && trackOf(shared.value?.tracks ?? [], track.value));
  return computed({
    get: () =>
      (saveLines.isPending.value ? saveLines.variables.value?.lines : own.value?.lines) ?? [],
    set: (lines) => {
      // A new track on its way has no id yet: saving again would add a second one.
      if (saveLines.isPending.value && !own.value) return;
      saveLines.mutate({ id: own.value?.id, lines });
    },
  });
}

/**
 * The laps of a run between the lines placed on its track, or else from the start line found there,
 * and the ones left out of the bests.
 */
function useLaps(param: ComputedRef<Param>, track: ComputedRef<Track | undefined>) {
  const team = useSharedLaps();
  const placed = usePlacedLines(track, team);
  function place(line: number, point: Point) {
    // Until the laps are read, the map does not show the lines there already are.
    if (!lapQuery.data.value) return;
    // Beside the track, it would be a start line that no run passes.
    if (!track.value || !isOnTrack(track.value, point)) return;
    const next = [...lines.value];
    next[line] = point;
    lines.value = next;
  }
  const lapQuery = useQuery({
    queryKey: ["laps", param, placed],
    queryFn: () => readLaps(param.value, placed.value),
    enabled: computed(() => track.value !== undefined && team.shared.value !== undefined),
    // The lines stay on the map, and keep the focus, while one of them moves.
    placeholderData: (previous, query) =>
      (query?.queryKey[1] as Param | undefined)?.id === param.value.id ? previous : undefined,
  });
  /** Changing the one found places it for the team. */
  const lines = computed({
    get: () => (placed.value.length > 0 ? placed.value : (lapQuery.data.value?.lines ?? [])),
    set: (next) => {
      placed.value = next;
    },
  });
  /** Whether the laps are all read, or there are none to read. */
  const lapsRead = computed(
    () =>
      team.shared.value !== undefined &&
      (track.value === undefined || lapQuery.data.value !== undefined || lapQuery.isError.value),
  );
  const gates = computed(() => gatesOf(lapQuery.data.value, placed.value.length === 0));

  const laps = computed(() =>
    markSkipped(lapQuery.data.value?.laps ?? [], team.shared.value?.skipped[param.value.id] ?? []),
  );
  /** Leaves a lap out of the best times, or counts it again, for the whole team. */
  function toggleLap({ start, end, skipped }: Lap) {
    team.saveSkip.mutate({ id: param.value.id, from: start, to: end, skipped: !skipped });
  }

  const linesFailure = team.failure;
  return { placed, lines, place, lapQuery, lapsRead, gates, laps, toggleLap, linesFailure };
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
