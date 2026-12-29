import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { type ClientResponse, DetailedError, hc, parseResponse } from "hono/client";
import type { AppType } from "server";
import { computed, type Ref, ref } from "vue";

export const signedOut = ref(false);

/** A Wi-Fi link that dies gives no error: a request would wait on it for minutes. */
const TIMEOUT_MS = 30_000;

export async function ask(url: RequestInfo | URL, init?: RequestInit) {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const given = init?.signal ?? timeout;
  // iPhones older than iOS 17.4 have no `AbortSignal.any`.
  const signal = AbortSignal.any?.([given, timeout]) ?? given;
  const response = await fetch(url, { ...init, signal });
  if (response.status === 401) signedOut.value = true;
  return response;
}

export const client = hc<AppType>("/", { fetch: ask });

/** What it refused once, it refuses again. */
export const isRefused = (error: Error) =>
  error instanceof DetailedError && Number(error.statusCode) < 500;

export function errorText(error: Error) {
  // What `fetch` throws when nothing answers, in words of its own in each browser.
  if (error instanceof TypeError || error.name === "TimeoutError") {
    return "The server cannot be reached";
  }
  const data = error instanceof DetailedError ? error.detail?.data : undefined;
  return typeof data?.error === "string" ? data.error : error.message;
}

/** What another computer can change: read again on coming back to the page. */
export function useShared<T>(key: string, read: () => Promise<T>) {
  return useQuery({ queryKey: [key], queryFn: read, staleTime: 0 });
}

/** Then reads the `keys` again, or without them all that the page shows. */
export function useSend<Input, Output>(send: (input: Input) => Promise<Output>, keys?: string[]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: () => {
      const changed = keys?.map((key) => ({ queryKey: [key] })) ?? [{}];
      return Promise.all(changed.map((filter) => queryClient.invalidateQueries(filter)));
    },
  });
}

type Param = { param: { id: string } };

type Savable<Row, Answer> = {
  $post: (args: { json: Row }) => Promise<Answer>;
  ":id": { $put: (args: Param & { json: Row }) => Promise<ClientResponse<unknown>> };
};

/** Adds a row, or changes the one that has the `id`. */
export function useSave<Row, Answer extends ClientResponse<unknown>>(
  route: Savable<Row, Answer>,
  keys?: string[],
) {
  const send = ({ id, ...row }: Row & { id?: number }) => {
    const json = row as Row;
    const answer =
      id === undefined
        ? route.$post({ json })
        : route[":id"].$put({ param: { id: String(id) }, json });
    return parseResponse(answer as Promise<Answer>);
  };
  return useSend(send, keys);
}

type Deletable = { $delete: (args: Param) => Promise<ClientResponse<unknown>> };

export function useDelete(route: Deletable, keys?: string[]) {
  return useSend((id: number) => parseResponse(route.$delete({ param: { id: String(id) } })), keys);
}

export function useFailure(...errors: Ref<Error | null>[]) {
  return computed(() => {
    const failed = errors.map((error) => error.value).find((error) => error !== null);
    return failed ? errorText(failed) : null;
  });
}
