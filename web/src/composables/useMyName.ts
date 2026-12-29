import { createSharedComposable, useLocalStorage } from "@vueuse/core";

/** `sync`: the form that sets it closes right after, which would drop a deferred write. */
export const useMyName = createSharedComposable(() =>
  useLocalStorage("my-name", "", { flush: "sync" }),
);
