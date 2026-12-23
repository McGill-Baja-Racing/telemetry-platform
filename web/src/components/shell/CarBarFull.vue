<script setup lang="ts">
import { ChartLine, CircleDot, Flag, Pencil, RefreshCw, Square, Upload } from "@lucide/vue";
import { onLetter } from "../../composables/onLetter.ts";
import UiButton from "../ui/UiButton.vue";
import UiStatus from "../ui/UiStatus.vue";
import UiValue from "../ui/UiValue.vue";
import CarNumber from "./CarNumber.vue";
import CarStateLabel from "./CarStateLabel.vue";
import { type CarState, type CarValue, isMarkable } from "./car.ts";

/**
 * The car's state at the bottom of the screen on a computer. It never blocks: a command shows what
 * it waits for, and a lost connection says that the car keeps recording. Each button appears once
 * its event is handled (`@stop`, `@mark`, …).
 */
const {
  state,
  number,
  detail,
  values = [],
  alert,
  warnings = 0,
  onStart,
  onStop,
  onOpen,
  onRename,
  onMark,
  onCancel,
  onRetry,
  onImport,
  onWarnings,
} = defineProps<{
  state: CarState;
  number: string;
  /** The line under the state: the run and its time, or when the car was last seen. */
  detail?: string;
  values?: CarValue[];
  /** What is going wrong, shown in place of the number of warnings. */
  alert?: string;
  warnings?: number;
  onStart?: () => void;
  onStop?: () => void;
  /** Opens the run of the last recording. */
  onOpen?: () => void;
  /** Renames the last recording. */
  onRename?: () => void;
  onMark?: () => void;
  onCancel?: () => void;
  onRetry?: () => void;
  onImport?: () => void;
  onWarnings?: () => void;
}>();

onLetter("r", () => {
  if (state === "idle") onStart?.();
});
onLetter("m", () => {
  if (isMarkable(state)) onMark?.();
});
</script>

<template>
  <section
    aria-label="Car status"
    class="@container flex min-h-16 flex-wrap items-center gap-x-5 gap-y-2 bg-chrome py-2.5 pr-3.5 pl-4.5"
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

    <div class="hidden min-w-0 flex-1 justify-center @6xl:flex">
      <span v-if="state === 'starting'" class="text-faint">
        The recording starts on its own. You can keep using the app.
      </span>
      <span v-else-if="state === 'offline'" class="text-faint">Past runs stay available</span>
      <template v-else>
        <span
          v-for="item in values"
          :key="item.label"
          class="grid gap-0.75 px-5.5 py-0.5 whitespace-nowrap not-first:border-l not-first:border-line-strong"
          :class="{ 'opacity-45': state === 'reconnecting' }"
        >
          <span class="text-xs leading-tight text-faint">{{ item.label }}</span>
          <UiValue :value="item.value" :unit="item.unit" class="text-xl" />
        </span>
      </template>
    </div>

    <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
      <template v-if="state === 'recording'">
        <UiButton v-if="warnings && onWarnings" variant="quiet" @click="onWarnings">
          <UiStatus v-if="alert" tone="crit">{{ alert }}</UiStatus>
          <UiStatus v-else tone="warn">{{ warnings }} {{ warnings === 1 ? "warning" : "warnings" }}</UiStatus>
        </UiButton>
        <UiButton v-if="onStop" @click="onStop"><Square />Stop</UiButton>
      </template>
      <UiButton v-else-if="state === 'starting' && onCancel" @click="onCancel">Cancel</UiButton>
      <template v-else-if="state === 'idle'">
        <UiButton v-if="onOpen" variant="quiet" @click="onOpen"><ChartLine />Open run</UiButton>
        <UiButton v-if="onRename" variant="quiet" @click="onRename"><Pencil />Rename</UiButton>
        <UiButton v-if="onStart" variant="live" shortcut="R" @click="onStart">
          <CircleDot />Start recording
        </UiButton>
      </template>
      <template v-else-if="state === 'reconnecting'">
        <span class="hidden max-w-62.5 text-sm leading-snug text-muted @2xl:inline">
          The car keeps recording on its SD card. Nothing is lost.
        </span>
        <UiButton v-if="onRetry" @click="onRetry"><RefreshCw />Retry now</UiButton>
      </template>
      <UiButton v-else-if="state === 'offline' && onImport" @click="onImport"><Upload />Import a log file</UiButton>
      <UiButton v-if="onMark && isMarkable(state)" variant="live" shortcut="M" @click="onMark">
        <Flag />Mark moment
      </UiButton>
    </div>
  </section>
</template>
