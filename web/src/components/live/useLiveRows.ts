import { useDocumentVisibility, useEventSource, useIntervalFn, useNow } from "@vueuse/core";
import type { LivePlace, LiveRow } from "server";
import { computed, shallowRef, watch } from "vue";
import { client } from "../../api.ts";
import type { Outline } from "../run/run.ts";
import { grownTrack, keptRows } from "./rows.ts";

/**
 * The car's values as they come, `rate` rows a second. It stops while the tab is hidden: the car
 * then has nothing to send. Pausing freezes what is shown, and rows keep coming.
 */
export function useLiveRows(rate: () => string) {
  const visibility = useDocumentVisibility();
  const { data, error } = useEventSource(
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
  // Several rows can come before the page draws: a watcher that waits for it would miss some.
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

  return {
    rows: computed(() => frozen.value ?? rows.value),
    paused: computed({
      get: () => frozen.value !== null,
      set: (paused) => {
        frozen.value = paused ? rows.value : null;
      },
    }),
    /** Where the car is and the ground it drove on, `silentSeconds` ago. Neither can be paused. */
    place,
    track,
    silentSeconds: computed(
      () => Math.max(now.value.getTime() - placedAt.value.getTime(), 0) / 1000,
    ),
    /** Until the server answers again. */
    lost: computed(() => error.value !== null),
  };
}
