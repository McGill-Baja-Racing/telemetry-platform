import { useDocumentVisibility, useEventSource } from "@vueuse/core";
import type { LiveRow } from "server";
import { computed, shallowRef, watch } from "vue";
import { client } from "../../api.ts";
import { keptRows } from "./rows.ts";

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
  // Several rows can come before the page draws: a watcher that waits for it would miss some.
  watch(
    data,
    (row) => {
      if (row) rows.value = keptRows(rows.value, row);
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
    /** Until the server answers again. */
    lost: computed(() => error.value !== null),
  };
}
