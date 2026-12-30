<script setup lang="ts">
import { UserRound } from "@lucide/vue";
import { computed } from "vue";
import { RouterLink } from "vue-router";
import { useMyTeam } from "../../composables/useMyTeam.ts";
import { canSignOut, signOut } from "../../composables/useSession.ts";
import { teamNav } from "../../navigation.ts";
import type { MenuItem } from "../ui/types.ts";
import UiIconButton from "../ui/UiIconButton.vue";
import UiMenu from "../ui/UiMenu.vue";
import AppWordmark from "./AppWordmark.vue";
import CarPill from "./CarPill.vue";
import ThemeButton from "./ThemeButton.vue";

const myTeam = useMyTeam();
const menuItems = computed((): MenuItem[] => [
  { heading: "My team" },
  ...teamNav.map(({ label }) => ({
    label,
    checked: label === myTeam.value,
    select: () => {
      myTeam.value = label;
    },
  })),
  ...(canSignOut.value ? ["separator" as const, { label: "Sign out", select: signOut }] : []),
]);
</script>

<template>
  <header class="flex items-center justify-between gap-2.5 px-4.5 pt-safe pb-2.5">
    <div class="flex flex-none items-center gap-2.5">
      <RouterLink to="/"><AppWordmark /></RouterLink>
      <ThemeButton />
    </div>
    <div class="flex min-w-0 items-center gap-1">
      <UiMenu :items="menuItems">
        <UiIconButton label="My team"><UserRound /></UiIconButton>
      </UiMenu>
      <CarPill size="sm" />
    </div>
  </header>
</template>
