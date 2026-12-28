<script setup lang="ts">
import { computed } from "vue";
import { allOf, chartsOf, pickedOf, type Signal } from "../../signals.ts";
import { indexAt } from "../chart/view.ts";
import RunChart from "./RunChart.vue";
import { type Highlight, momentsOf, type Samples } from "./run.ts";
import { removeSignals, setChart, type View } from "./views.ts";

/**
 * A chart for each group of the shown signals, with the highlighted moments shaded. The default
 * slot goes above the charts.
 */
const { groups, samples, view, highlight, moment } = defineProps<{
  runId: string;
  groups: Map<string, Signal[]>;
  samples?: Samples;
  view: View;
  highlight: Highlight | null;
  /** In seconds. */
  moment?: number;
}>();
const emit = defineEmits<{ cursor: [index: number | null] }>();

const marks = computed(() => {
  const signal = allOf(groups).find((s) => s.name === highlight?.signal);
  if (!samples || !highlight || !signal) return undefined;
  return { spans: momentsOf(samples, highlight), color: signal.color };
});

const picked = computed(() => pickedOf(allOf(groups), view.signals));
const charts = computed(() => {
  const values = samples?.values;
  // Their titles hold the place until the samples come.
  if (!values) return chartsOf(picked.value, {});
  return chartsOf(
    picked.value.filter(({ name }) => name in values),
    values,
  );
});

const detail = computed(() => {
  const bucket = samples?.bucket;
  if (!bucket) return "";
  return `Highs and lows of each ${bucket < 1 ? `${Math.round(bucket * 1000)} ms` : `${bucket} s`}`;
});
</script>

<template>
  <div class="@container grid grid-cols-1 gap-3">
    <slot />
    <template v-if="!samples">
      <div v-for="chart in charts" :key="chart.title" class="h-52">
        <h3 class="pl-11">{{ chart.title }}</h3>
      </div>
    </template>
    <RunChart
      v-for="chart in charts"
      v-else
      :key="chart.title"
      :run-id
      :names="chart.names"
      :title="chart.title"
      :unit="chart.unit"
      :digits="chart.digits"
      :time="samples.time"
      :series="chart.series"
      :marks
      :moment
      :at="moment !== undefined ? indexAt(samples.time, moment) : undefined"
      :reference="highlight && chart.names.includes(highlight.signal) ? highlight.value : undefined"
      :settings="view.charts[chart.title] ?? {}"
      @update:settings="setChart(view, chart.title, $event)"
      @remove="removeSignals(view, chart.names)"
      @cursor="emit('cursor', $event)"
    />
    <p v-if="picked.length === 0" class="text-faint">Pick signals to chart</p>
    <p v-else class="min-h-4.5 pl-11 text-sm text-faint">{{ detail }}</p>
  </div>
</template>
