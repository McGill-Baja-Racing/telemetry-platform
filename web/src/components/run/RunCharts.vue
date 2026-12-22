<script setup lang="ts">
import { computed } from "vue";
import type { Signal } from "../../signals.ts";
import type { ChartSettings } from "../chart/types.ts";
import { indexAt } from "../chart/view.ts";
import UiKbd from "../ui/UiKbd.vue";
import RunChart from "./RunChart.vue";
import { type Highlight, momentsOf, type Samples } from "./run.ts";

/**
 * A chart for each group of the shown signals, with the highlighted moments shaded. The default
 * slot goes above the charts.
 */
const { groups, samples, highlight, cursor } = defineProps<{
  runId: string;
  groups: Map<string, Signal[]>;
  samples?: Samples;
  highlight: Highlight | null;
  /** Seconds from the start of the run. */
  cursor: number;
}>();
/** The names of the signals, and how each chart is drawn, by title. */
const shown = defineModel<string[]>("shown", { required: true });
const settings = defineModel<Record<string, ChartSettings>>("settings", { required: true });
const emit = defineEmits<{ cursor: [index: number | null] }>();

/** Shaded from the samples shown, as precise as the lines, in the highlighted signal's colour. */
const marks = computed(() => {
  const signal = [...groups.values()].flat().find((s) => s.name === highlight?.signal);
  if (!samples || !highlight || !signal) return undefined;
  return { spans: momentsOf(samples, highlight), color: signal.color };
});

const charts = computed(() => {
  const data = samples;
  if (!data) return [];
  const loaded = [...groups.values()]
    .flat()
    .filter((signal) => shown.value.includes(signal.name) && signal.name in data.values);
  return [...Map.groupBy(loaded, (signal) => signal.chart)].map(([title, list]) => ({
    title,
    unit: list[0].unit,
    digits: list[0].digits,
    names: list.map((signal) => signal.name),
    series: list.map((signal) => ({
      label: signal.short,
      color: signal.color,
      values: data.values[signal.name],
    })),
  }));
});

/** Whether the values are the samples as recorded, or the highest and lowest of each bucket. */
const detail = computed(() => {
  const bucket = samples?.bucket;
  if (!bucket) return "Every sample, as recorded";
  return `Highs and lows of each ${bucket < 1 ? `${Math.round(bucket * 1000)} ms` : `${bucket} s`}`;
});
const modifier = navigator.userAgent.includes("Mac") ? "⌘" : "Ctrl";
</script>

<template>
  <div class="@container grid grid-cols-1 gap-4">
    <slot />
    <RunChart
      v-for="chart in charts"
      :key="chart.title"
      :run-id
      :names="chart.names"
      :title="chart.title"
      :unit="chart.unit"
      :digits="chart.digits"
      :time="samples?.time ?? []"
      :series="chart.series"
      :marks
      :at="samples && indexAt(samples.time, cursor)"
      :reference="highlight && chart.names.includes(highlight.signal) ? highlight.value : undefined"
      :settings="settings[chart.title] ?? {}"
      @update:settings="settings = { ...settings, [chart.title]: $event }"
      @remove="shown = shown.filter((name) => !chart.names.includes(name))"
      @cursor="emit('cursor', $event)"
    />
    <p v-if="charts.length === 0" class="text-faint">Pick signals to chart</p>
    <p v-else class="flex flex-wrap justify-between gap-x-6 gap-y-1 pl-11 text-sm text-faint">
      {{ detail }}
      <span class="hidden pointer-fine:inline">
        <UiKbd>{{ modifier }}</UiKbd> + scroll or pinch to zoom, <UiKbd>Shift</UiKbd> + scroll to pan
      </span>
    </p>
  </div>
</template>
