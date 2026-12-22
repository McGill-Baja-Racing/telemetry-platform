import { DetailedError, hc } from "hono/client";
import type { AppType } from "server";
import { computed, type Ref, ref } from "vue";

/** True once the server refuses a request without a session: the sign-in page then shows. */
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

/** What went wrong in the first of these requests that failed, such as a save or a delete. */
export function useFailure(...errors: Ref<Error | null>[]) {
  return computed(() => {
    const failed = errors.map((error) => error.value).find((error) => error !== null);
    return failed ? errorText(failed) : null;
  });
}
