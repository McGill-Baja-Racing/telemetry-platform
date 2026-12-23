<script setup lang="ts">
import { computed } from "vue";
import { formatChange, formatClock, formatLap, formatValue } from "../../format.ts";
import type { Signal } from "../../signals.ts";
import { type Lap, lapGap, sectorTimes } from "../run/run.ts";
import type { Column } from "../ui/types.ts";
import UiTable from "../ui/UiTable.vue";
import UiValue from "../ui/UiValue.vue";

type Stats = Record<string, { min: number; max: number; mean: number } | null>;

/**
 * Both laps' time and sectors, or the duration and distance of two whole runs, then each signal's
 * peak and mean, and the lowest value of a signal that goes below zero. The change is the first
 * minus the second.
 */
const { laps, runs, stats, signals, labels } = defineProps<{
  laps?: [Lap, Lap];
  /** Without laps: each run's seconds, and metres when the car moved. */
  runs?: { seconds: number; metres?: number }[];
  stats: [Stats | undefined, Stats | undefined];
  signals: Signal[];
  labels: [string, string];
}>();

const columns = computed((): Column[] => [
  { key: "label", label: "" },
  { key: "first", label: labels[0], align: "right" },
  { key: "second", label: labels[1], align: "right" },
  { key: "change", label: "Change", align: "right" },
]);

type Row = {
  label: string;
  first: string;
  second: string;
  change: string;
  unit?: string;
  changeUnit: string;
  faster?: boolean;
};

type Value = number | null | undefined;

/** The change is between the values as shown: 18.1 against 18.1 is no change. */
function measure(
  label: string,
  [first, second]: Value[],
  { digits, unit }: { digits: number; unit: string },
): Row {
  const change =
    typeof first === "number" && typeof second === "number"
      ? formatChange(Number(first.toFixed(digits)) - Number(second.toFixed(digits)), digits)
      : "–";
  const [a, b] = [first, second].map((value) => formatValue(value, digits));
  return { label, first: a, second: b, change, unit, changeUnit: unit };
}

/** "Acceleration Z" reads "acceleration Z" after "Peak", but "GPS speed" stays as it is. */
function lowerFirst(label: string) {
  return label.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());
}

function runRows([first, second]: NonNullable<typeof runs>): Row[] {
  const gap = first.seconds - second.seconds;
  const duration = {
    label: "Duration",
    first: formatClock(first.seconds, false),
    second: formatClock(second.seconds, false),
    change: `${gap < 0 ? "−" : "+"}${formatClock(Math.abs(gap), false)}`,
    changeUnit: "",
  };
  const [a, b] = [first, second].map(({ metres }) => metres && metres / 1000);
  return [duration, measure("Distance", [a, b], { digits: 1, unit: "km" })];
}

function lapRows(laps: [Lap, Lap]): Row[] {
  const [first, second] = laps.map((lap) => formatLap(lap.end - lap.start));
  const gap = lapGap(...laps);
  const lapTime = {
    label: "Lap time",
    first,
    second,
    change: formatChange(gap, 1),
    changeUnit: "s",
    faster: gap < 0,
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
      <span class="whitespace-normal text-muted">{{ row.label }}</span>
    </template>
    <template #cell-first="{ row }">
      <UiValue :value="row.first" :unit="row.unit" />
    </template>
    <template #cell-second="{ row }">
      <UiValue :value="row.second" :unit="row.unit" class="text-muted" />
    </template>
    <template #cell-change="{ row }">
      <UiValue :value="row.change" :unit="row.changeUnit" :class="row.faster ? 'text-ok' : 'text-muted'" />
    </template>
  </UiTable>
</template>
