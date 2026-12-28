<script setup lang="ts">
import { onClickOutside, useResizeObserver } from "@vueuse/core";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import { useTheme } from "../../composables/useTheme.ts";
import { formatClock, formatValue } from "../../format.ts";
import ChartLegend from "./ChartLegend.vue";
import { MAX_SPAN_SECONDS, withGaps } from "./gaps.ts";
import { bindTouch, bindWheel } from "./gestures.ts";
import { type ChartMarks, markHooks, yScale } from "./marks.ts";
import { smooth } from "./smooth.ts";
import type { ChartSeries } from "./types.ts";
import { useChartView } from "./useChartView.ts";
import { indexAt, zoomAround } from "./view.ts";

/**
 * A uPlot chart over time, distance or frequency, one unit each; charts with the same `sync` share
 * a cursor. On a page with a chart view it shows and moves its range. The default slot goes under
 * the title, `options` at its end.
 */
const {
  title,
  unit,
  time,
  axis = "time",
  series,
  height = 180,
  fill,
  sync,
  digits = 0,
  yRange,
  smoothing = 0,
  marks,
  reference,
  moment,
  at,
  firstOnTop,
} = defineProps<{
  title: string;
  unit?: string;
  /** Seconds since the start of the run, or before now (`ago`, negative), metres or hertz. */
  time: number[];
  axis?: "time" | "ago" | "distance" | "frequency";
  series: ChartSeries[];
  height?: number;
  fill?: boolean;
  sync?: string;
  digits?: number;
  yRange?: [number, number];
  /** In seconds. */
  smoothing?: number;
  marks?: ChartMarks;
  reference?: number;
  moment?: number;
  at?: number;
  /** Draws the first series over the others, not under them. */
  firstOnTop?: boolean;
}>();

const emit = defineEmits<{
  cursor: [index: number | null];
}>();

const frame = useTemplateRef("frame");
const plot = useTemplateRef("plot");
const theme = useTheme();
const view = axis === "frequency" ? null : useChartView();
const cursor = ref<{ index: number; left: number; top: number } | null>(null);
let chart: uPlot | null = null;

const shownIndexes = computed(() =>
  view ? view.shown.value.map((end) => indexAt(time, end)) : [0, time.length - 1],
);
const legendIndex = computed(
  () => cursor.value?.index ?? at ?? (axis === "ago" ? shownIndexes.value[1] : undefined),
);
const lines = computed(() =>
  series.map((line) => (smoothing ? smooth(time, line.values, smoothing) : line.values)),
);

function formatX(value: number, precise = true) {
  const number = (digits: number) =>
    precise
      ? formatValue(value, digits)
      : value.toLocaleString(undefined, { maximumFractionDigits: digits });
  if (axis === "frequency") return `${number(2)} Hz`;
  if (axis === "ago") return value > -0.05 ? "now" : `${number(1)} s`;
  return axis === "distance" ? `${Math.round(value)} m` : formatClock(value, precise);
}

/** On a distance axis, in metres: about 2 s at 40 km/h. */
const maxSpan = () =>
  ({
    time: MAX_SPAN_SECONDS,
    ago: MAX_SPAN_SECONDS,
    distance: 20,
    frequency: Number.POSITIVE_INFINITY,
  })[axis];

/** A finger leaves its last place on the chart: a tap elsewhere takes it away. */
onClickOutside(frame, () => chart?.setCursor({ left: -10, top: -10 }));

/**
 * Down to 10,000 times less than the strongest: lower is noise. uPlot leaves some ticks of a log
 * scale null.
 */
const amplitudeScale: uPlot.Scale = {
  distr: 3,
  range: (_, min, max) => uPlot.rangeLog(Math.max(min, max / 10_000), max, 10, true),
};

const decades: uPlot.Axis.Filter = (_, splits) =>
  splits.map((value) => (Number.isInteger(Math.log10(value)) ? value : null));

/** From the bottom up, as uPlot draws them. */
const stacked = <T,>(list: T[]) => (firstOnTop ? list.toReversed() : list);

function data(): uPlot.AlignedData {
  return [time, ...stacked(lines.value).map((values) => withGaps(time, values, maxSpan()))];
}

function onSelect(self: uPlot) {
  const { left, width } = self.select;
  if (width > 2) view?.show([self.posToVal(left, "x"), self.posToVal(left + width, "x")]);
  self.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
}

function bindGestures(over: HTMLElement) {
  if (!view) return;
  bindWheel(over, view, () => view.shown.value);
  bindTouch(over, view);
  over.addEventListener("dblclick", (event) => {
    const at = chart?.posToVal(event.offsetX, "x") ?? 0;
    view.show(zoomAround(view.shown.value, at, 2, view.bounds(), view.minSpan));
  });
}

function onCursor(self: uPlot) {
  const { idx, left } = self.cursor;
  if (idx === null || idx === undefined || left === undefined || left < 0 || !frame.value) {
    if (cursor.value) emit("cursor", null);
    cursor.value = null;
    return;
  }
  if (cursor.value?.index !== idx) emit("cursor", idx);
  const over = self.over.getBoundingClientRect();
  const box = frame.value.getBoundingClientRect();
  cursor.value = { index: idx, left: over.left - box.left + left, top: over.bottom - box.top };
}

function draw() {
  chart?.destroy();
  if (!plot.value) return;

  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(`--color-${name}`).trim() || name;
  const font = `11px ${style.getPropertyValue("--font-sans")}`;
  const drawn = stacked(series);
  const strokes = drawn.map((line) => token(line.color));
  const axisStyle: uPlot.Axis = {
    stroke: token("faint"),
    font,
    ticks: { show: false },
    grid: { stroke: token("line"), width: 1 },
  };

  chart = new uPlot(
    {
      width: plot.value.clientWidth,
      height: fill ? plot.value.clientHeight : height,
      legend: { show: false },
      // On the right, half the width of the last label, which would be cut otherwise.
      padding: [8, 16, 0, 0],
      scales: {
        x: { time: false, range: (_, min, max) => view?.shown.value ?? [min, max] },
        y: axis === "frequency" ? amplitudeScale : yScale(yRange, reference),
      },
      cursor: {
        y: false,
        drag: { x: view !== null, y: false, setScale: false },
        sync: sync ? { key: sync } : undefined,
        points: { size: 9, width: 2, stroke: token("screen"), fill: (_, index) => strokes[index - 1] ?? "" },
      },
      axes: [
        { ...axisStyle, size: 28, values: (_, ticks) => ticks.map((tick) => formatX(tick, false)) },
        {
          ...axisStyle,
          size: 44,
          values: (_, ticks) => ticks.map((tick) => tick?.toLocaleString() ?? ""),
          grid: { ...axisStyle.grid, ...(axis === "frequency" && { filter: decades }) },
        },
      ],
      series: [{}, ...drawn.map((line, index) => ({ label: line.label, stroke: strokes[index], width: 1.5 }))],
      hooks: {
        setSelect: [onSelect],
        setCursor: [onCursor],
        ...markHooks(() => ({ marks, reference, moment }), token, font),
      },
    },
    data(),
    plot.value,
  );
  bindGestures(chart.over);
}

onMounted(draw);
onBeforeUnmount(() => chart?.destroy());
// After the theme is applied to the page, or the chart reads the old theme's colours.
watch(() => theme.state.value, draw, { flush: "post" });
watch([() => yRange, () => reference], draw);
watch([() => marks, () => moment], () => chart?.redraw(false));
watch(
  () => view?.shown.value,
  (shown) => {
    if (shown) chart?.setScale("x", { min: shown[0], max: shown[1] });
  },
);
watch(() => series.map((line) => line.color).join(), draw);
watch(lines, () => chart?.setData(data()));
useResizeObserver(plot, ([entry]) => {
  if (!entry) return;
  const { width, height: room } = entry.contentRect;
  chart?.setSize({ width, height: fill ? room : height });
});
</script>

<template>
  <figure ref="frame" class="relative m-0 min-w-0" :class="{ 'flex h-full flex-col': fill }">
    <figcaption class="flex items-start gap-2.5 pb-2" :class="{ 'pl-11': !fill }">
      <div class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-1.5">
        <h2 class="text-base">{{ title }}</h2>
        <span v-if="unit" class="text-sm text-faint">{{ unit }}</span>
        <span v-if="smoothing" class="text-sm text-faint">smoothed over {{ smoothing }} s</span>
        <ChartLegend
          :series
          :lines
          :time
          :index="legendIndex"
          :shown="axis === 'ago' || axis === 'frequency' ? undefined : shownIndexes"
          :digits
          :max-span="maxSpan()"
        />
      </div>
      <slot name="options" />
    </figcaption>
    <slot />
    <div ref="plot" class="chart-plot" :class="{ 'min-h-0 flex-1': fill }" />
    <!-- Kept inside the chart: half of it sticking out would scroll a phone sideways. -->
    <span
      v-if="cursor"
      class="num pointer-events-none absolute -translate-x-1/2 rounded-sm bg-live px-1.5 py-1 text-2xs leading-none font-semibold whitespace-nowrap text-on-live"
      :style="{ left: `clamp(2rem, ${cursor.left}px, 100% - 2rem)`, top: `${cursor.top + 3}px` }"
    >
      {{ formatX(time[cursor.index] ?? 0) }}
    </span>
  </figure>
</template>

<style scoped>
/* uPlot draws its cursor line in the page, outside the canvas. */
.chart-plot :deep(.u-cursor-x) {
  border-right: 1.5px solid var(--color-live);
}

.chart-plot :deep(.u-select) {
  background: var(--color-selected);
}
</style>
