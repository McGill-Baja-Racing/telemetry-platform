import { createGlobalState, useLocalStorage } from "@vueuse/core";

/**
 * The decimal mark the spreadsheet of this computer reads, for CSV files and copied tables. It
 * follows the browser's language until picked, then stays as picked.
 */
export const useDecimal = createGlobalState(() => {
  const guess = (1.5).toLocaleString().includes(",") ? "," : ".";
  return useLocalStorage<"." | ",">("decimal", guess, { writeDefaults: false });
});
