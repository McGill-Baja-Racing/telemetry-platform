import { createGlobalState, useLocalStorage } from "@vueuse/core";

/** `writeDefaults: false`: follows the browser's language until picked. */
export const useDecimal = createGlobalState(() => {
  const guess = (1.5).toLocaleString().includes(",") ? "," : ".";
  return useLocalStorage<"." | ",">("decimal", guess, { writeDefaults: false });
});
