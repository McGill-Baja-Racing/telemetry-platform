<script setup lang="ts">
import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { refDebounced } from "@vueuse/core";
import { computed } from "vue";
import { useFailure } from "../../api.ts";
import { formatValue } from "../../format.ts";
import LineChart from "../chart/LineChart.vue";
import { spectrum } from "../chart/spectrum.ts";
import type { ChartSeries } from "../chart/types.ts";
import { usePageChartView } from "../chart/useChartView.ts";
import { readSamples } from "./queries.ts";

/**
 * The frequencies of a chart's signals `names` over the range shown of the run `runId`, read
 * sample by sample: chart points are each a bucket's lowest and highest value once a range is long,
 * which no frequency survives. The default slot is the chart's options.
 */
const { runId, names, title, unit, series } = defineProps<{
  runId: string;
  names: string[];
  title: string;
  unit: string;
  series: ChartSeries[];
}>();

const view = usePageChartView();
/** Read once the range settles, not at every step of a zoom or a drag. */
const range = refDebounced(view.view, 400);
const { data: samples, isFetching, error } = useQuery({
  queryKey: ["spectrum", () => runId, () => names, range],
  queryFn: () => readSamples({ id: runId }, names, 2500, range.value),
  placeholderData: keepPreviousData,
});
const failure = useFailure(error);

const frequencies = computed(() => {
  const read = samples.value;
  if (!read || read.bucket !== null) return null;
  return spectrum(read.time, names.map((name) => read.values[name] ?? []));
});
/** Why there is no spectrum, once the samples are read. */
const missing = computed(() => {
  if (failure.value) return failure.value;
  if (!samples.value) return "Reading every sample…";
  if (samples.value.bucket !== null) {
    return "Too many samples here for frequencies: zoom in to a few minutes";
  }
  return "Too few samples here for frequencies: show a longer part of the run";
});

/**
 * The first line's strongest frequency, which the legend shows until the cursor moves. A flat line
 * has none. Below `LOWEST_HZ`, the course itself shows over a range of minutes, rather than the car.
 */
const LOWEST_HZ = 0.5;
const peak = computed(() => {
  const read = frequencies.value;
  const first = read?.amplitudes[0];
  if (!read || !first) return undefined;
  const from = read.hz.findIndex((hz) => hz >= LOWEST_HZ);
  const above = first.slice(from);
  const strongest = Math.max(...above);
  return from >= 0 && strongest > 0 ? from + above.indexOf(strongest) : undefined;
});
</script>

<template>
  <LineChart
    v-if="frequencies"
    :title
    :unit
    :digits="2"
    axis="frequency"
    :time="frequencies.hz"
    :series="series.map((line, index) => ({ ...line, values: frequencies?.amplitudes[index] ?? [] }))"
    :at="peak"
    sync="spectrum"
    :class="{ 'opacity-50': isFetching }"
  >
    <template #options><slot /></template>
    <p v-if="peak !== undefined" class="pb-2 pl-11 text-sm text-muted">
      Strongest above {{ LOWEST_HZ }} Hz:
      <b class="num font-semibold text-fg">{{ formatValue(frequencies.hz[peak], 2) }} Hz</b>
    </p>
  </LineChart>
  <div v-else class="grid grid-cols-1 gap-2">
    <div class="flex items-center justify-between gap-2.5 pl-11">
      <h3>{{ title }}</h3>
      <slot />
    </div>
    <p class="grid h-45 place-items-center rounded-lg bg-raised px-4 text-center text-faint">
      {{ missing }}
    </p>
  </div>
</template>
