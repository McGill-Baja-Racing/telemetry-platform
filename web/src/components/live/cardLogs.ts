import { useQuery } from "@tanstack/vue-query";
import { type InferResponseType, parseResponse } from "hono/client";
import { computed } from "vue";
import { client } from "../../api.ts";
import { useCar } from "../shell/car.ts";
import type { Tone } from "../ui/types.ts";

type Log = InferResponseType<typeof client.api.collector.logs.$get>[number];

export const logStates: Record<Log["state"], { tone: Tone; word: string }> = {
  collected: { tone: "ok", word: "Imported" },
  waiting: { tone: "info", word: "Waiting" },
  failed: { tone: "crit", word: "Could not be read" },
  empty: { tone: "off", word: "Empty" },
};

export function useCardLogs() {
  const { car, hasCar } = useCar();
  const {
    data: logs,
    error,
    refetch,
  } = useQuery({
    queryKey: ["card"],
    queryFn: () => parseResponse(client.api.collector.logs.$get()),
    refetchInterval: 10_000,
    enabled: hasCar,
  });
  const lastLog = computed(() => logs.value?.find((log) => log.name === car.value?.status?.file));
  const lastRun = computed(() => {
    const id = lastLog.value?.runId;
    return id === undefined ? undefined : `/runs/${id}`;
  });
  return { logs, error, refetch, lastLog, lastRun };
}
