import { DetailedError, hc } from "hono/client";
import type { AppType } from "server";
import { computed, type Ref } from "vue";

export const client = hc<AppType>("/");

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
