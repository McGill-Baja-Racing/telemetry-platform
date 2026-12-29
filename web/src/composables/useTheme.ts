import { Moon, Sun, SunMoon } from "@lucide/vue";
import { createSharedComposable, useColorMode } from "@vueuse/core";

export const themes = [
  { label: "Auto", value: "auto", icon: SunMoon },
  { label: "Light", value: "light", icon: Sun },
  { label: "Dark", value: "dark", icon: Moon },
] as const;

/** The script in index.html applies the same `theme` choice before the app loads. */
export const useTheme = createSharedComposable(() =>
  useColorMode({ attribute: "data-theme", storageKey: "theme" }),
);
