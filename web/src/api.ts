import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { type ClientResponse, DetailedError, hc, parseResponse } from "hono/client";
import type { AppType } from "server";
import { computed, type Ref, ref } from "vue";

export const signedOut = ref(false);

export const client = hc<AppType>("/", {
  fetch: async (...request: Parameters<typeof fetch>) => {
    const response = await fetch(...request);
    if (response.status === 401) signedOut.value = true;
    return response;
  },
});

/** What went wrong, in the server's own words when its answer had an `error` message. */
export function errorText(error: Error) {
  const data = error instanceof DetailedError ? error.detail?.data : undefined;
  return typeof data?.error === "string" ? data.error : error.message;
}

/**
 * Sends a change to the server, such as a save or a delete. What queries read under one of `keys` is
 * then read again before the change counts as done.
 */
export function useSend<Input, Output>(send: (input: Input) => Promise<Output>, keys: string[]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: () =>
      Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
  });
}

type Deletable = {
  $delete: (args: { param: { id: string } }) => Promise<ClientResponse<unknown>>;
};

/** Deletes the one of `route` with an id, then reads again what is kept under one of `keys`. */
export function useDelete(route: Deletable, keys: string[]) {
  return useSend((id: number) => parseResponse(route.$delete({ param: { id: String(id) } })), keys);
}

/** What went wrong in the first of these requests that failed, such as a save or a delete. */
export function useFailure(...errors: Ref<Error | null>[]) {
  return computed(() => {
    const failed = errors.map((error) => error.value).find((error) => error !== null);
    return failed ? errorText(failed) : null;
  });
}
