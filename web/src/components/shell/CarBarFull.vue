<script setup lang="ts">
import { ChartLine, CircleDot, Flag, Pencil, Square } from "@lucide/vue";
import { onLetter } from "../../composables/onLetter.ts";
import { countOf } from "../../format.ts";
import UiButton from "../ui/UiButton.vue";
import UiStatus from "../ui/UiStatus.vue";
import CarNumber from "./CarNumber.vue";
import CarStateLabel from "./CarStateLabel.vue";
import { type CarState, isMarkable } from "./car.ts";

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
    class="flex min-h-16 items-center gap-2 bg-chrome py-2.5 pr-3.5 pl-4.5"
  >
    <div class="mr-3 flex min-w-53.5 flex-1 items-center gap-2.75">
      <CarNumber :idle="state === 'offline'">{{ number }}</CarNumber>
      <div class="grid min-w-0 leading-snug">
        <CarStateLabel :state />
        <small class="truncate text-xs text-faint tabular-nums">
          {{ detail }}
        </small>
      </div>
    </div>

    <template v-if="state === 'recording'">
      <UiButton v-if="warnings && onWarnings" variant="quiet" class="min-w-0" @click="onWarnings">
        <UiStatus :tone="alert ? 'crit' : 'warn'" class="min-w-0">
          <span class="truncate">{{ alert ?? countOf(warnings, "warning") }}</span>
        </UiStatus>
      </UiButton>
      <UiButton v-if="onStop" variant="primary" class="mr-6" @click="onStop"><Square />Stop recording</UiButton>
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
  </section>
</template>
