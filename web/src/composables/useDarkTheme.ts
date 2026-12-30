import { createSharedComposable, useDark } from "@vueuse/core";

/**
 * True in the dark theme. Follows the computer's theme until the other one is picked.
 * The script in index.html applies the same `theme` choice before the app loads.
 */
export const useDarkTheme = createSharedComposable(() =>
  useDark({ attribute: "data-theme", valueLight: "light", storageKey: "theme" }),
);
