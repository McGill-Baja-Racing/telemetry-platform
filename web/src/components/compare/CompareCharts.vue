<script setup lang="ts">
import { computed } from "vue";
import type { Signal } from "../../signals.ts";
import LineChart from "../chart/LineChart.vue";
import type { Aligned, Axis } from "./align.ts";

/**
 * For laps, the time the first one gains or loses along the way, then a chart per signal with the
 * first lap in the signal's colour over the second in grey. All share one cursor, and `cursor` gives
 * its index in `aligned.x`, or null when it leaves.
 */
const { aligned, signals, labels, axis } = defineProps<{
  aligned: Aligned;
  signals: Signal[];
  labels: [string, string];
  axis: Axis;
}>();
const emit = defineEmits<{ cursor: [index: number | null] }>();

const charts = computed(() =>
  signals
    .filter((signal) => signal.name in aligned.values[0] && signal.name in aligned.values[1])
    .map((signal) => ({
      signal,
      series: [
        { label: labels[0], color: signal.color, values: aligned.values[0][signal.name] },
        { label: labels[1], color: "muted", values: aligned.values[1][signal.name] },
      ],
    })),
);
</script>

<template>
  <div class="grid min-w-0 gap-4">
    <LineChart
      v-if="aligned.delta"
      title="Time difference"
      :unit="`s, below 0 ${labels[0]} is ahead`"
      :digits="2"
      :time="aligned.x"
      :axis
      :series="[{ label: 'Difference', color: 'fg', values: aligned.delta }]"
      :height="110"
      sync="compare"
      @cursor="emit('cursor', $event)"
    />
    <LineChart
      v-for="{ signal, series } in charts"
      :key="signal.name"
      :title="signal.label"
      :unit="signal.unit"
      :digits="signal.digits"
      :time="aligned.x"
      :axis
      :series
      :height="150"
      first-on-top
      sync="compare"
      @cursor="emit('cursor', $event)"
    />
  </div>
</template>
