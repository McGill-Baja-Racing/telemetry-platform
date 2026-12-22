<script setup lang="ts">
import { computed } from "vue";
import type { Signal } from "../../signals.ts";
import type { ChartSettings } from "../chart/types.ts";
import { indexAt } from "../chart/view.ts";
import RunChart from "./RunChart.vue";
import RunSignals from "./RunSignals.vue";
import { type Highlight, momentsOf, type Samples } from "./run.ts";

/**
 * The view's signals beside a chart for each group of them, with the highlighted moments shaded.
 * The default slot goes above the charts.
 */
const { groups, samples, highlight, cursor } = defineProps<{
  runId: string;
  groups: Map<string, Signal[]>;
  samples?: Samples;
  highlight: Highlight | null;
  /** Seconds from the start of the run. */
  cursor: number;
}>();
/** The view's name, the names of its signals, and how it draws each chart, by title. */
const view = defineModel<string>("view", { required: true });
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
</script>

<template>
  <div class="flex flex-col gap-8 @5xl:flex-row @5xl:items-start">
    <RunSignals
      v-model:view="view"
      v-model:shown="shown"
      :groups
      :run-id
      class="order-last @5xl:order-first @5xl:w-48 @5xl:flex-none"
    />
    <div class="@container grid min-w-0 flex-1 gap-4">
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
    </div>
  </div>
</template>
