import { useQuery } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { computed } from "vue";
import { client } from "../../api.ts";
import { useCar } from "../shell/car.ts";

/** The finished logs on the car's SD card, whether each one is here, and the run it became. */
export function useCardLogs() {
  const { car, hasCar } = useCar();
  const { data: logs } = useQuery({
    queryKey: ["card"],
    queryFn: () => parseResponse(client.api.collector.logs.$get()),
    refetchInterval: 10_000,
    enabled: hasCar,
  });
  /** The page of the last recording's run, once it is here. */
  const lastRun = computed(() => {
    const id = logs.value?.find((log) => log.name === car.value?.status?.file)?.runId;
    return id === undefined ? undefined : `/runs/${id}`;
  });
  return { logs, lastRun };
}
