<script setup lang="ts">
import { ChevronRight, Flag } from "@lucide/vue";
import { type RouteLocationRaw, RouterLink } from "vue-router";
import UiButton from "../ui/UiButton.vue";
import UiStatus from "../ui/UiStatus.vue";
import CarNumber from "./CarNumber.vue";
import CarStateLabel from "./CarStateLabel.vue";
import { type CarState, isMarkable } from "./car.ts";

/**
 * The car's state on a phone, above the tab bar. It opens `to`; with `@mark`, a button marks a
 * moment.
 */
const {
  state,
  number,
  detail,
  alert,
  to,
  onMark,
} = defineProps<{
  state: CarState;
  number: string;
  detail?: string;
  alert?: string;
  to?: RouteLocationRaw;
  onMark?: () => void;
}>();
</script>

<template>
  <section aria-label="Car status">
    <div class="mx-2.5 flex items-center rounded-2xl bg-chrome">
      <component
        :is="to ? RouterLink : 'div'"
        :to
        class="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2"
      >
        <CarNumber size="sm" :idle="state === 'offline'">{{ number }}</CarNumber>
        <span class="grid min-w-0 flex-1 leading-tight">
          <CarStateLabel :state class="text-sm" />
          <span class="truncate text-xs text-faint">
            <UiStatus v-if="alert" tone="crit">{{ alert }}</UiStatus>
            <template v-else>{{ detail }}</template>
          </span>
        </span>
        <ChevronRight v-if="to && !(onMark && isMarkable(state))" class="text-faint" />
      </component>
      <UiButton
        v-if="onMark && isMarkable(state)"
        variant="live"
        class="mr-1.5"
        aria-label="Mark moment"
        @click="onMark"
      >
        <Flag />Mark
      </UiButton>
    </div>
  </section>
</template>
