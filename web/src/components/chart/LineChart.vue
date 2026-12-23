<script setup lang="ts">
import { onClickOutside, useResizeObserver } from "@vueuse/core";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import { useTheme } from "../../composables/useTheme.ts";
import { formatClock, formatValue } from "../../format.ts";
import { lastValue, MAX_SPAN_SECONDS, withGaps } from "./gaps.ts";
import { bindTouch, bindWheel } from "./gestures.ts";
import { type ChartMarks, markHooks, yScale } from "./marks.ts";
import { smooth } from "./smooth.ts";
import type { ChartSeries } from "./types.ts";
import { useChartView } from "./useChartView.ts";
import { indexAt, zoomAround } from "./view.ts";

/**
 * A time series chart, drawn with uPlot. One unit per chart: two measures go in two charts with
 * the same `sync` key, which then share one cursor. The legend shows the values at the cursor, or
 * the lowest and highest values shown when the cursor is elsewhere: the last ones on an `ago` axis,
 * and nothing on a `frequency` axis. On a page with a chart view, every chart shows
 * its range and moves it: drag across to zoom in, double-click to zoom out, and the gestures of
 * `bindWheel` and `bindTouch`. The default slot goes under the title, and `options` at its end.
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
} = defineProps<{
  title: string;
  unit?: string;
  /**
   * Seconds since the start of the run, one per sample, or before now (`ago`, negative), metres on a
   * distance axis, or hertz.
   */
  time: number[];
  axis?: "time" | "ago" | "distance" | "frequency";
  series: ChartSeries[];
  height?: number;
  /** Takes the height of its parent instead of `height`. */
  fill?: boolean;
  sync?: string;
  /** Decimals shown in the legend. */
  digits?: number;
  /** A fixed y axis; it fits the data otherwise. */
  yRange?: [number, number];
  /** Seconds each line is averaged over, only as drawn. The legend shows the drawn values. */
  smoothing?: number;
  marks?: ChartMarks;
  /** A value drawn as a dashed line, such as a threshold. The y axis then fits it too. */
  reference?: number;
  /** A place on the x axis drawn as a red line, such as a note's moment. */
  moment?: number;
  /** The index the legend shows until the cursor is on the chart, such as a note's moment. */
  at?: number;
}>();

const emit = defineEmits<{
  /** The index in `time` under the cursor, or null when the cursor leaves. */
  cursor: [index: number | null];
}>();

const frame = useTemplateRef("frame");
const plot = useTemplateRef("plot");
const theme = useTheme();
/** A frequency axis has no times to show, so it keeps to itself. */
const view = axis === "frequency" ? null : useChartView();
const cursor = ref<{ index: number; left: number; top: number } | null>(null);
let chart: uPlot | null = null;

/** The samples between the two ends of the chart. */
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

/** The longest silence a line is drawn across: on a distance axis, about 2 s at 40 km/h. */
const maxSpan = () =>
  ({
    time: MAX_SPAN_SECONDS,
    ago: MAX_SPAN_SECONDS,
    distance: 20,
    frequency: Number.POSITIVE_INFINITY,
  })[axis];

function valueAt(values: (number | null)[], index: number) {
  return formatValue(lastValue(time, values, index, maxSpan()), digits);
}

/** The lowest and highest values shown of each line, such as "14 to 77". */
const ranges = computed(() =>
  lines.value.map((values) => {
    const [from, to] = shownIndexes.value;
    let [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const value of values.slice(from, to + 1)) {
      if (value === null) continue;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    return low > high ? "–" : `${formatValue(low, digits)} to ${formatValue(high, digits)}`;
  }),
);
/** A finger leaves its last place on the chart: a tap elsewhere takes it away. */
onClickOutside(frame, () => chart?.setCursor({ left: -10, top: -10 }));

/**
 * Amplitudes span decades, so a frequency axis has a log scale, down to 10,000 times less than the
 * strongest: lower is noise. uPlot then leaves some of its ticks null, unlabelled.
 */
const amplitudeScale: uPlot.Scale = {
  distr: 3,
  range: (_, min, max) => uPlot.rangeLog(Math.max(min, max / 10_000), max, 10, true),
};

/** Keeps the grid lines at powers of ten, out of the ten that uPlot draws in each. */
const decades: uPlot.Axis.Filter = (_, splits) =>
  splits.map((value) => (Number.isInteger(Math.log10(value)) ? value : null));

function data(): uPlot.AlignedData {
  return [time, ...lines.value.map((values) => withGaps(time, values, maxSpan()))];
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
  const strokes = series.map((line) => token(line.color));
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
      series: [{}, ...series.map((line, index) => ({ label: line.label, stroke: strokes[index], width: 1.5 }))],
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
watch(
  lines,
  () => {
    if (chart && chart.series.length === series.length + 1) {
      chart.setData(data());
    } else {
      draw();
    }
  },
);
useResizeObserver(plot, ([entry]) => {
  if (!entry) return;
  const { width, height: room } = entry.contentRect;
  chart?.setSize({ width, height: fill ? room : height });
});
</script>

<template>
  <figure ref="frame" class="relative m-0 min-w-0" :class="{ 'flex h-full flex-col': fill }">
    <!-- The options stay at the end of the title's line, centred on it, when the legend wraps. -->
    <figcaption class="flex items-start gap-2.5 pb-2" :class="{ 'pl-11': !fill }">
      <div class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-1.5">
        <h3>{{ title }}</h3>
        <span v-if="unit" class="text-sm text-faint">{{ unit }}</span>
        <span v-if="smoothing" class="text-sm text-faint">smoothed over {{ smoothing }} s</span>
        <span class="ml-auto flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          <span v-for="(line, index) in series" :key="line.label" class="inline-flex items-baseline gap-1.5">
            <i class="h-0.75 w-3 self-center rounded-xs" :style="{ background: `var(--color-${line.color})` }" />
            {{ line.label }}
            <!-- The range keeps its place under the value, so that pointing at the chart moves nothing. -->
            <b class="num grid min-w-8 text-right font-semibold text-fg">
              <span v-if="axis !== 'ago' && axis !== 'frequency'" class="col-start-1 row-start-1" :class="{ invisible: legendIndex !== undefined }">
                {{ ranges[index] }}
              </span>
              <span v-if="legendIndex !== undefined" class="col-start-1 row-start-1">{{ valueAt(lines[index], legendIndex) }}</span>
            </b>
          </span>
        </span>
      </div>
      <slot name="options" />
    </figcaption>
    <slot />
    <div ref="plot" class="chart-plot" :class="{ 'min-h-0 flex-1': fill }" />
    <!-- Kept inside the chart: at an edge, half of it would stick out and scroll a phone sideways. -->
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
/* uPlot draws its cursor line in the page, outside the canvas: it is the live red, like the pill. */
.chart-plot :deep(.u-cursor-x) {
  border-right: 1.5px solid var(--color-live);
}

.chart-plot :deep(.u-select) {
  background: var(--color-selected);
}
</style>
