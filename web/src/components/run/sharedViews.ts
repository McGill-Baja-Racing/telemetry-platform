import { type InferRequestType, parseResponse } from "hono/client";
import { watch } from "vue";
import { client, useSend, useShared } from "../../api.ts";
import { type Chosen, nameSignals } from "../../signals.ts";

const api = client.api.views;
const key = "views";

export function useSharedViews() {
  const query = useShared(key, () => parseResponse(api.$get()));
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
