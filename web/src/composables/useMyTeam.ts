import { createSharedComposable, useLocalStorage } from "@vueuse/core";

/** The team this browser works for, kept until there are accounts (#13); empty until picked. */
export const useMyTeam = createSharedComposable(() => useLocalStorage("my-team", ""));
