import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { computed, watch } from "vue";
import { client, signedOut } from "../../api.ts";
import { countOf, formatPercent } from "../../format.ts";
import { logTitle } from "./logName.ts";

export function useCollector() {
  const { data: collector } = useQuery({
    queryKey: ["collector"],
    queryFn: () => parseResponse(client.api.collector.$get()),
    refetchInterval: 2000,
    enabled: () => !signedOut.value,
  });
  const queryClient = useQueryClient();
  watch(
    [() => collector.value?.finished, () => collector.value?.toFetch],
    ([finished, toFetch = 0], [finishedBefore = finished, toFetchBefore = 0]) => {
      if (finished === finishedBefore && toFetch >= toFetchBefore) return;
      queryClient.invalidateQueries({ queryKey: ["recordings"] });
      queryClient.invalidateQueries({ queryKey: ["card"] });
    },
  );

  const collecting = computed(() => {
    const task = collector.value?.current;
    if (task) {
      return task.step === "downloading"
        ? `Downloading ${logTitle(task.log)}, ${formatPercent(task.progress)}`
        : `Importing ${logTitle(task.log)}`;
    }
    const { toSend = 0, changesToSend = 0, toFetch = 0 } = collector.value ?? {};
    const waiting = [
      toSend && countOf(toSend, "run"),
      changesToSend && countOf(changesToSend, "change"),
    ].filter(Boolean);
    if (waiting.length) return `${waiting.join(" and ")} to send online`;
    return toFetch ? `${countOf(toFetch, "run")} to get from online` : undefined;
  });

  return { collecting, alert: computed(() => collector.value?.alert) };
}
