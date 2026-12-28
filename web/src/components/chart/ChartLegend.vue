<script setup lang="ts">
import { computed } from "vue";
import { formatValue } from "../../format.ts";
import { lastValue } from "./gaps.ts";
import type { ChartSeries } from "./types.ts";

/**
 * Each line of a chart with its value at `index` of `time`, or else the lowest and highest values
 * between the two `shown` indexes, such as "14 to 77". A line without a label shows its value alone.
 */
const { series, lines, time, index, shown, digits, maxSpan } = defineProps<{
  series: ChartSeries[];
  lines: (number | null)[][];
  time: number[];
  index?: number;
  shown?: number[];
  digits: number;
  maxSpan: number;
}>();

const ranges = computed(() =>
  lines.map((values) => {
    if (!shown) return "";
    const [from, to] = shown;
    let [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const value of values.slice(from, to + 1)) {
      if (value === null) continue;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    return low > high ? "–" : `${formatValue(low, digits)} to ${formatValue(high, digits)}`;
  }),
);

function valueAt(values: (number | null)[], at: number) {
  return formatValue(lastValue(time, values, at, maxSpan), digits);
}
</script>

<template>
  <span class="ml-auto flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
    <span v-for="(line, i) in series" :key="line.label" class="inline-flex items-baseline gap-1.5">
      <template v-if="line.label">
        <i class="h-0.75 w-3 self-center rounded-xs" :style="{ background: `var(--color-${line.color})` }" />
        {{ line.label }}
      </template>
      <b class="num grid min-w-8 text-right font-semibold text-fg">
        <span v-if="shown" class="col-start-1 row-start-1" :class="{ invisible: index !== undefined }">
          {{ ranges[i] }}
        </span>
        <span v-if="index !== undefined" class="col-start-1 row-start-1">{{ valueAt(lines[i], index) }}</span>
      </b>
    </span>
  </span>
</template>
