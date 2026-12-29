import { useQuery } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { client } from "../../api.ts";

export function useLiveSignals() {
  return useQuery({
    queryKey: ["live-signals"],
    queryFn: () => parseResponse(client.api.live.signals.$get()),
  });
}
