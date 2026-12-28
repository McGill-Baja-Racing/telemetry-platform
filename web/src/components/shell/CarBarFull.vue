<script setup lang="ts">
import { ChartLine, CircleDot, Flag, Pencil, Square } from "@lucide/vue";
import { onLetter } from "../../composables/onLetter.ts";
import { countOf } from "../../format.ts";
import UiButton from "../ui/UiButton.vue";
import UiStatus from "../ui/UiStatus.vue";
import CarNumber from "./CarNumber.vue";
import CarStateLabel from "./CarStateLabel.vue";
import { type CarState, isMarkable } from "./car.ts";

/**
 * The car's state at the bottom of a computer's screen. Each button appears once its event is
 * handled.
 */
const {
  state,
  number,
  detail,
  alert,
  warnings = 0,
  onStart,
  onStop,
  onOpen,
  onRename,
  onMark,
  onWarnings,
} = defineProps<{
  state: CarState;
  number: string;
  detail?: string;
  alert?: string;
  warnings?: number;
  onStart?: () => void;
  onStop?: () => void;
  onOpen?: () => void;
  onRename?: () => void;
  onMark?: () => void;
  onWarnings?: () => void;
}>();

onLetter(
  "r",
  () => onStart?.(),
  () => state === "idle" && onStart !== undefined,
);
onLetter("m", () => {
  if (isMarkable(state)) onMark?.();
});
</script>

<template>
  <section
    aria-label="Car status"
    class="flex min-h-16 flex-wrap items-center gap-x-5 gap-y-2 bg-chrome py-2.5 pr-3.5 pl-4.5"
  >
    <div class="flex min-w-53.5 items-center gap-2.75">
      <CarNumber :idle="state === 'offline'">{{ number }}</CarNumber>
      <div class="grid min-w-0 leading-snug">
        <CarStateLabel :state />
        <small class="truncate text-xs text-faint tabular-nums">
          {{ detail }}
        </small>
      </div>
    </div>

    <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
      <template v-if="state === 'recording'">
        <UiButton v-if="warnings && onWarnings" variant="quiet" @click="onWarnings">
          <UiStatus v-if="alert" tone="crit">{{ alert }}</UiStatus>
          <UiStatus v-else tone="warn">{{ countOf(warnings, "warning") }}</UiStatus>
        </UiButton>
        <UiButton v-if="onStop" class="mr-6" @click="onStop"><Square />Stop</UiButton>
      </template>
      <template v-else-if="state === 'idle'">
        <UiButton v-if="onOpen" variant="quiet" @click="onOpen"><ChartLine />Open last run</UiButton>
        <UiButton v-if="onRename" variant="quiet" @click="onRename"><Pencil />Rename last run</UiButton>
        <UiButton v-if="onStart" variant="live" shortcut="R" @click="onStart">
          <CircleDot />Start recording
        </UiButton>
      </template>
      <UiButton v-if="onMark && isMarkable(state)" variant="live" shortcut="M" @click="onMark">
        <Flag />Mark moment
      </UiButton>
    </div>
  </section>
</template>
