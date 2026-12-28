<script setup lang="ts">
import { UsersRound } from "@lucide/vue";
import { computed } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { useNavigation } from "../../composables/useNavigation.ts";
import UiMenu from "../ui/UiMenu.vue";

const { phone, teams, isActive } = useNavigation();
const router = useRouter();
const teamItems = computed(() =>
  teams.value.map(({ label, to }) => ({ label, select: () => router.push(to) })),
);
const tab = "grid min-h-11 flex-1 justify-items-center gap-0.75 py-1 text-2xs font-medium transition-colors";
</script>

<template>
  <nav v-if="phone.length" aria-label="Main navigation" class="flex bg-screen px-1.5 pt-2 pb-safe">
    <RouterLink
      v-for="item in phone"
      :key="item.to"
      :to="item.to"
      :aria-current="isActive(item) ? 'page' : undefined"
      :class="[tab, isActive(item) ? 'text-fg' : 'text-faint']"
    >
      <component :is="item.icon" class="size-5" />
      {{ item.label }}
    </RouterLink>
    <UiMenu :items="teamItems">
      <button type="button" :class="[tab, teams.some(isActive) ? 'text-fg' : 'text-faint']">
        <UsersRound class="size-5" />
        Teams
      </button>
    </UiMenu>
  </nav>
</template>
