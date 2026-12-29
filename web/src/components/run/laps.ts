import { useQuery } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { type ComputedRef, computed, type Ref } from "vue";
import { client, useSave, useSend, useShared } from "../../api.ts";
import { bringOver, keptInBrowser } from "./bringOver.ts";
import {
  bestLap,
  equalSectors,
  isOnTrack,
  type Lap,
  lapAt,
  type Point,
  type Track,
  trackOf,
} from "./run.ts";

const lapsApi = client.api.recordings[":id"].laps;
const tracksApi = client.api.tracks;

type Param = { id: string };

/** `lines` are the start line, then the sector lines; empty lets the server find a start line. */
export function readLaps(param: Param, lines: Point[]) {
  const query = { lines: lines.map(({ lat, lon }) => `${lat},${lon}`).join(";") };
  return parseResponse(lapsApi.$get({ param, query }));
}

type SharedLaps = {
  tracks: { id?: number; lines: Point[] }[];
  skipped: Record<string, number[]>;
};

async function readSharedLaps() {
  // Tried again at the next read when it fails: the browser keeps them until then.
  await bringOver(localStorage, (json) => parseResponse(tracksApi.browser.$post({ json }))).catch(
    () => {},
  );
  return parseResponse(tracksApi.$get());
}

/** `skipped` has a moment, in seconds, inside each skipped lap of each run. */
export function useSharedLaps() {
  const key = "shared-laps";
  const { data, error } = useShared(key, readSharedLaps);
  const shared = computed((): SharedLaps | undefined => {
    if (data.value) return data.value;
    if (!error.value) return undefined;
    // A server without the tables yet: the browser still shows what it kept.
    const { tracks, skipped } = keptInBrowser(localStorage);
    return { tracks: tracks.map((lines) => ({ lines })), skipped };
  });
  const saveLines = useSave(tracksApi, [key]);
  const saveSkip = useSend(
    ({ id, ...json }: { id: string; from: number; to: number; skipped: boolean }) =>
      parseResponse(tracksApi.skipped[":id"].$put({ param: { id }, json })),
    [key],
  );
  const failure = computed(() => {
    if (error.value) return "Could not load the lines of the track";
    if (saveLines.error.value) return "Could not save the lines of the track";
    return saveSkip.error.value ? "Could not save which laps are left out" : null;
  });
  return { shared, saveLines, saveSkip, failure };
}

export function markSkipped(laps: Omit<Lap, "skipped">[], skips: number[]): Lap[] {
  const indexes = skips.map((at) => lapAt(laps, at));
  return laps.map((lap, i) => ({ ...lap, skipped: indexes.includes(i) }));
}

/** `distance` is in metres into the lap; `auto` says that nobody placed the line. */
export type Gate = {
  line: number;
  sector: number;
  distance: number;
  gate: Point[];
  auto?: boolean;
};

function gatesOf(found: Awaited<ReturnType<typeof readLaps>> | undefined, auto: boolean): Gate[] {
  if (!found?.gate) return [];
  const sectors = found.sectors.map((sector, i) => ({ ...sector, sector: i + 2 }));
  return [{ line: 0, sector: 1, distance: 0, gate: found.gate, auto }, ...sectors];
}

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

function useSectors(
  track: ComputedRef<Track | undefined>,
  run: { laps: Ref<Lap[]>; gates: Ref<Gate[]>; lines: Ref<Point[]> },
) {
  return computed({
    get: () => String(run.gates.value.length),
    set: (count) => {
      const best = bestLap(run.laps.value);
      if (!track.value || !best) return;
      run.lines.value = [run.lines.value[0], ...equalSectors(track.value, best, Number(count))];
    },
  });
}

export function useLaps(param: ComputedRef<Param>, track: ComputedRef<Track | undefined>) {
  const team = useSharedLaps();
  const placed = usePlacedLines(track, team);
  function place(line: number, point: Point) {
    // Until the laps are read, the map does not show the lines there already are.
    if (!lapQuery.data.value) return;
    if (!track.value || !isOnTrack(track.value, point)) return;
    const next = [...lines.value];
    next[line] = point;
    lines.value = next;
  }
  const lapQuery = useQuery({
    queryKey: ["laps", param, placed],
    queryFn: () => readLaps(param.value, placed.value),
    // While the run changes, `track` can still be the one before.
    enabled: computed(
      () => param.value.id !== "" && track.value !== undefined && team.shared.value !== undefined,
    ),
    // The lines stay on the map, and keep the focus, while one of them moves.
    placeholderData: (previous, query) =>
      (query?.queryKey[1] as Param | undefined)?.id === param.value.id ? previous : undefined,
  });
  const lines = computed({
    get: () => (placed.value.length > 0 ? placed.value : (lapQuery.data.value?.lines ?? [])),
    set: (next) => {
      placed.value = next;
    },
  });
  const lapsRead = computed(
    () =>
      team.shared.value !== undefined &&
      (track.value === undefined || lapQuery.data.value !== undefined || lapQuery.isError.value),
  );
  const gates = computed(() => gatesOf(lapQuery.data.value, placed.value.length === 0));

  const laps = computed(() =>
    markSkipped(lapQuery.data.value?.laps ?? [], team.shared.value?.skipped[param.value.id] ?? []),
  );
  const sectors = useSectors(track, { laps, gates, lines });
  function toggleLap({ start, end, skipped }: Lap) {
    team.saveSkip.mutate({ id: param.value.id, from: start, to: end, skipped: !skipped });
  }

  const linesFailure = team.failure;
  return {
    placed,
    lines,
    place,
    lapQuery,
    lapsRead,
    gates,
    laps,
    sectors,
    toggleLap,
    linesFailure,
  };
}
