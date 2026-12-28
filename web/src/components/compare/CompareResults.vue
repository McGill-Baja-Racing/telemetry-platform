<script setup lang="ts">
import type { InferResponseType } from "hono/client";
import { computed } from "vue";
import type { client } from "../../api.ts";
import { formatChange, formatClock, formatLap, formatValue } from "../../format.ts";
import type { Signal } from "../../signals.ts";
import { type Lap, lapGap, sectorTimes } from "../run/run.ts";
import type { Column } from "../ui/types.ts";
import UiTable from "../ui/UiTable.vue";
import UiValue from "../ui/UiValue.vue";

type Stats = InferResponseType<(typeof client.api.recordings)[":id"]["stats"]["$get"], 200>;

/**
 * Both laps' time and sectors, or the duration and distance of two whole runs, then each signal's
 * peak and mean, and the lowest value of a signal that goes below zero. The difference is the first
 * minus the second.
 */
const { laps, runs, stats, signals, labels } = defineProps<{
  laps?: [Lap, Lap];
  runs?: { seconds: number; metres?: number }[];
  stats: [Stats | undefined, Stats | undefined];
  signals: Signal[];
  labels: [string, string];
}>();

const columns = computed((): Column[] => [
  { key: "label", label: "" },
  { key: "first", label: labels[0], align: "right" },
  { key: "second", label: labels[1], align: "right" },
  { key: "difference", label: "Difference", align: "right" },
]);

type Row = {
  label: string;
  first: string;
  second: string;
  difference: string;
  unit?: string;
  /** Only where the row's own values have another unit, or none to say. */
  differenceUnit?: string;
};

type Value = number | null | undefined;

/** The difference is between the values as shown: 18.1 against 18.1 is none. */
function measure(
  label: string,
  [first, second]: Value[],
  { digits, unit }: { digits: number; unit: string },
): Row {
  const difference =
    typeof first === "number" && typeof second === "number"
      ? formatChange(Number(first.toFixed(digits)) - Number(second.toFixed(digits)), digits)
      : "–";
  const [a, b] = [first, second].map((value) => formatValue(value, digits));
  return { label, first: a, second: b, difference, unit };
}

function lowerFirst(label: string) {
  return label.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());
}

function runRows([first, second]: NonNullable<typeof runs>): Row[] {
  const gap = first.seconds - second.seconds;
  const duration = {
    label: "Duration",
    first: formatClock(first.seconds, false),
    second: formatClock(second.seconds, false),
    difference: `${gap < 0 ? "−" : "+"}${formatClock(Math.abs(gap), false)}`,
  };
  const [a, b] = [first, second].map(({ metres }) => metres && metres / 1000);
  return [duration, measure("Distance", [a, b], { digits: 1, unit: "km" })];
}

function lapRows(laps: [Lap, Lap]): Row[] {
  const [first, second] = laps.map((lap) => formatLap(lap.end - lap.start));
  const lapTime = {
    label: "Lap time",
    first,
    second,
    difference: formatChange(lapGap(...laps), 1),
    differenceUnit: "s",
  };
  const [own, other] = laps.map(sectorTimes);
  // Without a sector line on one of the tracks, the others would not cut both laps alike.
  const sectors =
    own.length === other.length
      ? own.map((time, i) => measure(`Sector ${i + 1}`, [time, other[i]], { digits: 1, unit: "s" }))
      : [];
  return [lapTime, ...sectors];
}

const rows = computed((): Row[] => {
  const head = laps ? lapRows(laps) : runs ? runRows(runs) : [];
  const measures = signals.flatMap((signal) => {
    const of = (key: "min" | "max" | "mean") => stats.map((list) => list?.[signal.name]?.[key]);
    const name = lowerFirst(signal.label);
    const lowest = of("min");
    const signed = lowest.some((value) => value !== undefined && value < 0);
    return [
      measure(`Peak ${name}`, of("max"), signal),
      ...(signed ? [measure(`Lowest ${name}`, lowest, signal)] : []),
      measure(`Mean ${name}`, of("mean"), signal),
    ];
  });
  return [...head, ...measures];
});
</script>

<template>
  <UiTable :columns :rows :row-key="(row) => row.label">
    <template #cell-label="{ row }">
      <span class="whitespace-normal text-muted">
        {{ row.label }}<small v-if="row.unit" class="ml-1.5 text-xs text-faint">{{ row.unit }}</small>
      </span>
    </template>
    <template #cell-second="{ row }">
      <span class="text-muted">{{ row.second }}</span>
    </template>
    <template #cell-difference="{ row }">
      <UiValue :value="row.difference" :unit="row.differenceUnit" class="text-muted" />
    </template>
  </UiTable>
</template>
