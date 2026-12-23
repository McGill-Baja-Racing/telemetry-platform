import { useQuery } from "@tanstack/vue-query";
import { type InferRequestType, parseResponse } from "hono/client";
import { watch } from "vue";
import { client, useSend } from "../../api.ts";
import { type Chosen, nameSignals } from "../../signals.ts";

const api = client.api.views;
const key = "views";

/**
 * The names people gave to signals and boards, used wherever the app names one, and the views the
 * teams share. No data from a server without the tables.
 */
export function useSharedViews() {
  const query = useQuery({
    queryKey: [key],
    queryFn: () => parseResponse(api.$get()),
    staleTime: 0,
    retry: false,
  });
  watch(query.data, (data) => data && nameSignals(data.names), { immediate: true });
  return query;
}

export function useSaveName() {
  return useSend((json: Chosen) => parseResponse(api.names.$put({ json })), [key]);
}

export function useShareView() {
  type Shared = InferRequestType<typeof api.teams.$put>["json"];
  return useSend((json: Shared) => parseResponse(api.teams.$put({ json })), [key]);
}
