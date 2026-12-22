import { useQuery } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { client } from "../../api.ts";

/** The signals the car sends, which only a new firmware changes. */
export function useLiveSignals() {
  return useQuery({
    queryKey: ["live-signals"],
    queryFn: () => parseResponse(client.api.live.signals.$get()),
    staleTime: Number.POSITIVE_INFINITY,
  });
}
