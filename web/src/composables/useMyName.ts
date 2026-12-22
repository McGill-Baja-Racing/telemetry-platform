import { createSharedComposable, useLocalStorage } from "@vueuse/core";

/**
 * The name this browser writes under, typed once, until there are accounts (#13). Stored at once:
 * the form that sets it closes right after, which would drop a deferred write.
 */
export const useMyName = createSharedComposable(() =>
  useLocalStorage("my-name", "", { flush: "sync" }),
);
