<script setup lang="ts">
import { ZoomIn, ZoomOut } from "@lucide/vue";
import { useQuery } from "@tanstack/vue-query";
import { computed } from "vue";
import { formatClock } from "../../format.ts";
import { usePageChartView } from "../chart/useChartView.ts";
import type { Note } from "../notes/notes.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import { readSamples } from "./queries.ts";
import RunOverview from "./RunOverview.vue";
import { type Lap, lapOf, sectorOf } from "./run.ts";

/** What the charts show, ways to zoom and back to the whole lap or run, and the whole run strip. */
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
  const sector = inLap.value ? sectorOf(inLap.value.lap, range.value) : 0;
  const part = sector ? `, sector ${sector}` : ` of ${laps.length}`;
  const name = inLap.value ? `Lap ${inLap.value.index + 1}${part}, ` : "";
  return `${name}${formatClock(range.value[0])} to ${formatClock(range.value[1])}`;
});
</script>

<template>
  <div class="grid grid-cols-1 gap-3">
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
        <UiIconButton label="Zoom out (−)" size="sm" :disabled="!range" @click="view.zoom(2)">
          <ZoomOut />
        </UiIconButton>
        <UiIconButton label="Zoom in (+)" size="sm" :disabled="narrowest" @click="view.zoom(0.5)">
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
  </div>
</template>
