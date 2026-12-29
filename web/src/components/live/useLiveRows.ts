import { useDocumentVisibility, useEventSource, useIntervalFn, useNow } from "@vueuse/core";
import type { LivePlace, LiveRow } from "server";
import { computed, shallowRef, watch } from "vue";
import { client } from "../../api.ts";
import type { Outline } from "../run/run.ts";
import { grownTrack, keptRows } from "./rows.ts";

const STALLED_SECONDS = 5;

export function useLiveRows(rate: () => string) {
  const visibility = useDocumentVisibility();
  const { data, error, eventSource, open } = useEventSource(
    () =>
      visibility.value === "visible"
        ? client.api.live.stream.$path({ query: { rate: rate() } })
        : undefined,
    ["row"] as const,
    {
      autoReconnect: true,
      serializer: { read: (text): LiveRow | null => (text ? JSON.parse(text) : null) },
    },
  );

  const rows = shallowRef<LiveRow[]>([]);
  const frozen = shallowRef<LiveRow[] | null>(null);
  const place = shallowRef<LivePlace>();
  const track = shallowRef<Outline>({ lat: [], lon: [], starts: [] });
  const placedAt = shallowRef(new Date());
  const now = useNow({ scheduler: (update) => useIntervalFn(update, 1000) });
  // Sync: several rows can come before the page draws, and none may be missed.
  watch(
    data,
    (row) => {
      if (!row) return;
      rows.value = keptRows(rows.value, row);
      place.value = row.place;
      placedAt.value = new Date();
      if (row.track) track.value = grownTrack(track.value, row.track);
    },
    { flush: "sync" },
  );

  const silentSeconds = computed(
    () => Math.max(now.value.getTime() - placedAt.value.getTime(), 0) / 1000,
  );
  // A dead Wi-Fi link closes nothing. A stream that is closed opens again by itself.
  useIntervalFn(() => {
    const isClosed = eventSource.value?.readyState === EventSource.CLOSED;
    if (silentSeconds.value > STALLED_SECONDS && !isClosed) open();
  }, STALLED_SECONDS * 1000);

  return {
    rows: computed(() => frozen.value ?? rows.value),
    paused: computed({
      get: () => frozen.value !== null,
      set: (paused) => {
        frozen.value = paused ? rows.value : null;
      },
    }),
    place,
    track,
    silentSeconds,
    lost: computed(() => error.value !== null),
  };
}
