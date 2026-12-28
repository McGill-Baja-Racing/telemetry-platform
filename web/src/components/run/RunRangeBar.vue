<script setup lang="ts">
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "@lucide/vue";
import { useQuery } from "@tanstack/vue-query";
import { computed } from "vue";
import { formatClock, formatLap, formatValue } from "../../format.ts";
import { usePageChartView } from "../chart/useChartView.ts";
import type { Note } from "../notes/notes.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import { readSamples } from "./queries.ts";
import RunOverview from "./RunOverview.vue";
import { type Lap, lapOf, sectorOf } from "./run.ts";

/**
 * What the charts show, ways to zoom, to step from lap to lap and back to the whole lap or run, and
 * the whole run strip.
 */
const { runId, signal, laps, duration, notes } = defineProps<{
  runId: string;
  signal?: string;
  laps: Lap[];
  duration: number;
  notes: Note[];
}>();
const emit = defineEmits<{ note: [note: Note] }>();

const view = usePageChartView();
const { data: samples } = useQuery({
  queryKey: ["overview", computed(() => runId), computed(() => signal)],
  queryFn: () => readSamples({ id: runId }, [signal ?? ""], 500, null),
  enabled: computed(() => signal !== undefined),
});
const overview = computed(() => {
  const data = samples.value;
  const values = data?.values[signal ?? ""];
  return data && values ? { time: data.time, values } : undefined;
});
const range = view.view;
const inLap = computed(() => (range.value ? lapOf(laps, range.value) : undefined));
const narrowest = computed(() => {
  const [from, to] = view.shown.value;
  return to - from <= view.minSpan * 1.01;
});

const label = computed(() => {
  if (!range.value) return "Whole run";
  const [from, to] = range.value;
  const times = [from, to].map((seconds) => formatClock(seconds, to - from < 10)).join(" to ");
  if (!inLap.value) return times;
  const { index, lap, whole } = inLap.value;
  const sector = sectorOf(lap, range.value);
  if (sector) return `Lap ${index + 1}, sector ${sector}, ${formatValue(to - from, 1)} s`;
  return `Lap ${index + 1} of ${laps.length}, ${whole ? formatLap(lap.end - lap.start) : times}`;
});

/** The laps that the arrows go to. */
const beside = computed((): { previous?: Lap; next?: Lap } => {
  if (!range.value) return { previous: laps.at(-1), next: laps[0] };
  if (inLap.value) {
    const { index } = inLap.value;
    return { previous: laps[index - 1], next: laps[index + 1] };
  }
  const middle = (range.value[0] + range.value[1]) / 2;
  return {
    previous: laps.findLast((lap) => lap.end <= middle),
    next: laps.find((lap) => lap.start >= middle),
  };
});

const showLap = (lap?: Lap) => lap && view.show([lap.start, lap.end]);
const modifier = navigator.userAgent.includes("Mac") ? "⌘" : "Ctrl";
</script>

<template>
  <div class="grid grid-cols-1 gap-1">
    <div class="flex min-h-7 items-center gap-2 pointer-coarse:min-h-10">
      <span class="num mr-2 min-w-0 truncate font-medium">{{ label }}</span>
      <UiButton
        v-if="inLap && !inLap.whole"
        variant="quiet"
        size="sm"
        @click="showLap(inLap.lap)"
      >
        Show whole lap
      </UiButton>
      <UiButton v-else-if="range" variant="quiet" size="sm" @click="view.show(null)">Show whole run</UiButton>
      <div v-if="laps.length" class="ml-auto flex flex-none items-center max-sm:-mr-1.5">
        <UiIconButton label="Previous lap" size="sm" :disabled="!beside.previous" @click="showLap(beside.previous)">
          <ChevronLeft />
        </UiIconButton>
        <UiIconButton label="Next lap" size="sm" :disabled="!beside.next" @click="showLap(beside.next)">
          <ChevronRight />
        </UiIconButton>
      </div>
      <div class="-mr-1.5 flex flex-none items-center max-sm:hidden" :class="laps.length ? 'ml-2' : 'ml-auto'">
        <UiIconButton :label="`Zoom out (−), or ${modifier} + scroll`" size="sm" :disabled="!range" @click="view.zoom(2)">
          <ZoomOut />
        </UiIconButton>
        <UiIconButton :label="`Zoom in (+), or ${modifier} + scroll`" size="sm" :disabled="narrowest" @click="view.zoom(0.5)">
          <ZoomIn />
        </UiIconButton>
      </div>
    </div>
    <RunOverview
      v-if="overview"
      :time="overview.time"
      :values="overview.values"
      :duration
      :laps
      :notes
      @note="emit('note', $event)"
    />
    <div v-else-if="signal" class="h-10 rounded-md bg-sunk" />
  </div>
</template>
