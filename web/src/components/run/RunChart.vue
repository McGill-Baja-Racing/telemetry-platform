<script setup lang="ts">
import LineChart from "../chart/LineChart.vue";
import type { ChartMarks } from "../chart/marks.ts";
import type { ChartSeries, ChartSettings } from "../chart/types.ts";
import RunChartOptions from "./RunChartOptions.vue";
import RunSpectrum from "./RunSpectrum.vue";

/**
 * A chart of the run with its options, over time or as the frequencies of its signals `names` in
 * the range shown of the run `runId`.
 */
defineProps<{
  runId: string;
  names: string[];
  title: string;
  unit: string;
  digits: number;
  time: number[];
  series: ChartSeries[];
  marks?: ChartMarks;
  moment?: number;
  reference?: number;
  at?: number;
}>();
const settings = defineModel<ChartSettings>("settings", { required: true });
const emit = defineEmits<{
  remove: [];
  cursor: [index: number | null];
}>();
</script>

<template>
  <RunSpectrum v-if="settings.frequency" :run-id :names :title :unit :series>
    <RunChartOptions v-model="settings" :series @remove="emit('remove')" />
  </RunSpectrum>
  <LineChart
    v-else
    :title
    :unit
    :digits
    :time
    :series
    :y-range="settings.y"
    :smoothing="settings.smoothing"
    :marks
    :moment
    :reference
    :at
    sync="run"
    @cursor="emit('cursor', $event)"
  >
    <template #options>
      <RunChartOptions v-model="settings" :series @remove="emit('remove')" />
    </template>
  </LineChart>
</template>
