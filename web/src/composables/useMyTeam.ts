import { createSharedComposable, useLocalStorage } from "@vueuse/core";

export const useMyTeam = createSharedComposable(() => useLocalStorage("my-team", ""));
