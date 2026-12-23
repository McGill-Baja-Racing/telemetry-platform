<script setup lang="ts">
import { UserRound } from "@lucide/vue";
import { computed } from "vue";
import { RouterLink } from "vue-router";
import { useMyTeam } from "../../composables/useMyTeam.ts";
import { canSignOut, signOut } from "../../composables/useSession.ts";
import { themes, useTheme } from "../../composables/useTheme.ts";
import { teamNamed, teamNav } from "../../navigation.ts";
import type { MenuItem } from "../ui/types.ts";
import UiIconButton from "../ui/UiIconButton.vue";
import UiMenu from "../ui/UiMenu.vue";
import AppWordmark from "./AppWordmark.vue";
import CarPill from "./CarPill.vue";

const { store: theme } = useTheme();
const index = computed(() => Math.max(themes.findIndex((option) => option.value === theme.value), 0));
const current = computed(() => themes[index.value]);

/** The team this phone works for, as the sidebar sets it on a computer. */
const myTeam = useMyTeam();
const team = computed(() => teamNamed(myTeam.value));
const menuItems = computed((): MenuItem[] => [
  ...teamNav.map(({ label }) => ({
    label,
    checked: label === myTeam.value,
    select: () => {
      myTeam.value = label;
    },
  })),
  ...(canSignOut.value ? ["separator" as const, { label: "Sign out", select: signOut }] : []),
]);

function nextTheme() {
  theme.value = themes[(index.value + 1) % themes.length].value;
}
</script>

<template>
  <header class="flex items-center justify-between gap-2.5 px-4.5 pt-safe pb-2.5">
    <RouterLink to="/"><AppWordmark /></RouterLink>
    <div class="flex min-w-0 items-center gap-1">
      <UiMenu :items="menuItems">
        <UiIconButton :label="team ? `Team: ${team.label}` : 'Pick your team'">
          <component :is="team?.icon ?? UserRound" :style="team && { color: `var(--color-${team.color})` }" />
        </UiIconButton>
      </UiMenu>
      <UiIconButton :label="`Theme: ${current.label}`" @click="nextTheme">
        <component :is="current.icon" />
      </UiIconButton>
      <CarPill size="sm" />
    </div>
  </header>
</template>
