<script setup lang="ts">
import { ZoomIn, ZoomOut } from "@lucide/vue";
import { computed } from "vue";
import { formatClock } from "../../format.ts";
import { usePageChartView } from "../chart/useChartView.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiKbd from "../ui/UiKbd.vue";
import RunOverview from "./RunOverview.vue";
import { type Lap, lapOf } from "./run.ts";

/** What the charts show, ways to zoom and back to the whole lap or run, and the whole run strip. */
const { laps, duration, overview } = defineProps<{
  laps: Lap[];
  duration: number;
  overview?: { time: number[]; values: (number | null)[] };
}>();

const view = usePageChartView();
const range = view.view;
const inLap = computed(() => (range.value ? lapOf(laps, range.value) : undefined));
const narrowest = computed(() => {
  const [from, to] = view.shown.value;
  return to - from <= view.minSpan * 1.01;
});
const modifier = navigator.userAgent.includes("Mac") ? "⌘" : "Ctrl";

const label = computed(() => {
  if (!range.value) return "Whole run";
  const name = inLap.value ? `Lap ${inLap.value.index + 1} of ${laps.length}, ` : "";
  return `${name}${formatClock(range.value[0])} to ${formatClock(range.value[1])}`;
});
</script>

<template>
  <div class="grid gap-4">
    <!-- One line that never wraps, so zooming never moves the charts: the hint shows where it fits. -->
    <div class="flex min-h-7 items-center gap-2 pointer-coarse:min-h-10">
      <span class="num mr-2 min-w-0 truncate font-medium">{{ label }}</span>
      <UiButton
        v-if="inLap && !inLap.whole"
        variant="quiet"
        size="sm"
        @click="view.show([inLap.lap.start, inLap.lap.end])"
      >
        Show whole lap
      </UiButton>
      <UiButton v-else-if="range" variant="quiet" size="sm" @click="view.show(null)">Show whole run</UiButton>
      <div class="-mr-1.5 ml-auto flex flex-none items-center max-sm:hidden">
        <span class="mr-2 hidden text-sm text-faint @3xl:pointer-fine:inline">
          <UiKbd>{{ modifier }}</UiKbd> + scroll or pinch to zoom, <UiKbd>Shift</UiKbd> + scroll to pan
        </span>
        <UiIconButton label="Zoom out (−)" size="sm" :disabled="!range" @click="view.zoom(2)">
          <ZoomOut />
        </UiIconButton>
        <UiIconButton label="Zoom in (+)" size="sm" :disabled="narrowest" @click="view.zoom(0.5)">
          <ZoomIn />
        </UiIconButton>
      </div>
    </div>
    <RunOverview v-if="overview" :time="overview.time" :values="overview.values" :duration :laps />
  </div>
</template>
