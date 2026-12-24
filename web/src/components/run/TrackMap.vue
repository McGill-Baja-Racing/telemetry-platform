<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";
import { formatValue } from "../../format.ts";
import { MAX_SPAN_SECONDS } from "../chart/gaps.ts";
import { indexAt } from "../chart/view.ts";
import { type Frame, fittedFrame, fromMap, heldFrame, toMap, WIDTH } from "./frame.ts";
import type { Gate } from "./queries.ts";
import { type Outline, type Point, speedByPlace, speedScale, type Track } from "./run.ts";

/**
 * The GPS track of a run, north up, with the shown range coloured by speed, the car at the cursor
 * and the lines that cut its laps. With `@place`, a click places the start line while there is
 * none; then every line moves by dragging it, or with the arrow keys.
 */
const {
  track,
  range = null,
  cursor = null,
  car,
  gates = [],
  fill,
  onPlace,
} = defineProps<{
  /** A run's, or the one a car is still driving, drawn in one colour. */
  track: Track | Outline;
  /** Seconds from the start of the run; the whole run when null. */
  range?: [number, number] | null;
  cursor?: number | null;
  /** Where the car is, on a track it is still driving: `isOld` when it may have left since. */
  car?: Point & { isOld: boolean };
  gates?: Gate[];
  /** As high as its parent. The scale then holds until a growing track leaves the map. */
  fill?: boolean;
  onPlace?: (line: number, point: Point) => void;
}>();

const svg = useTemplateRef("svg");
/** Shades from slow to fast, all of GPS speed's own colour. */
const SHADES = Array.from({ length: 8 }, (_, i) => {
  const share = Math.round(28 + (72 * i) / 7);
  return `color-mix(in oklab, var(--color-drivers) ${share}%, var(--color-sunk))`;
});

const frame = computed<Frame>((held) => {
  if (!fill) return fittedFrame(track);
  const { lat, lon } = car ?? { lat: [], lon: [] };
  return heldFrame({ lat: track.lat.concat(lat), lon: track.lon.concat(lon) }, held);
});
const placed = (point: Point) => toMap(frame.value, point);

const pointAt = (fix: number) => ({ lat: track.lat[fix], lon: track.lon[fix] });
/** A run, with its times and speeds. */
const run = computed(() => ("time" in track ? track : null));
/** Whether GPS dropped out before this fix. */
const isApart = (fix: number) =>
  "time" in track
    ? fix === 0 || track.time[fix] - track.time[fix - 1] > MAX_SPAN_SECONDS
    : track.starts[fix];
/** Each fix on the map. */
const fixes = computed(() =>
  track.lat.map((_, i) => ({
    at: placed(pointAt(i))
      .map((value) => value.toFixed(1))
      .join(" "),
    apart: isApart(i),
  })),
);

const whole = computed(() => fixes.value.map(({ at, apart }) => (apart ? "M" : "L") + at).join(""));
const scale = computed(() => run.value && speedScale(run.value));
/** One path per shade. */
const shaded = computed(() => {
  if (!run.value || !scale.value) return [];
  const { time } = run.value;
  const [from, to] = range ? range.map((seconds) => indexAt(time, seconds)) : [0, time.length - 1];
  const [slow, fast] = scale.value;
  const paths = SHADES.map(() => "");
  speedByPlace(run.value, from, to).forEach((speed, i) => {
    const { at, apart } = fixes.value[from + i];
    if (i === 0 || apart) return;
    const shade = Math.floor(((speed - slow) / (fast - slow)) * SHADES.length);
    const line = `M${fixes.value[from + i - 1].at}L${at}`;
    paths[Math.min(Math.max(shade, 0), SHADES.length - 1)] += line;
  });
  return paths;
});
const dot = computed(() => {
  if (car) return placed(car);
  if (cursor === null || !run.value) return null;
  return placed(pointAt(indexAt(run.value.time, cursor)));
});

/** The line being dragged, and the fix it goes to. */
const dragged = ref<{ line: number; fix: number }>();

function closestFix(point: Point) {
  const { shrink } = frame.value;
  let closest = 0;
  let least = Number.POSITIVE_INFINITY;
  for (let i = 0; i < track.lat.length; i++) {
    const away = Math.hypot(track.lat[i] - point.lat, (track.lon[i] - point.lon) * shrink);
    if (away < least) [closest, least] = [i, away];
  }
  return closest;
}

function pointUnder(event: PointerEvent): Point {
  const matrix = svg.value?.getScreenCTM()?.inverse();
  const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
  return fromMap(frame.value, x, y);
}

function click(event: PointerEvent) {
  if (gates.length === 0) onPlace?.(0, pointUnder(event));
}

function grab(event: PointerEvent, line: number) {
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
  dragged.value = { line, fix: closestFix(pointUnder(event)) };
}

function drag(event: PointerEvent) {
  if (dragged.value) dragged.value.fix = closestFix(pointUnder(event));
}

function drop() {
  if (dragged.value) onPlace?.(dragged.value.line, pointAt(dragged.value.fix));
  dragged.value = undefined;
}

/** About 5 m at a time, along the way the car drives. */
function step(event: KeyboardEvent, { line, gate: [a, b] }: Gate) {
  const by = { ArrowRight: 3, ArrowUp: 3, ArrowLeft: -3, ArrowDown: -3 }[event.key];
  if (!by) return;
  event.preventDefault();
  const fix = closestFix({ lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 }) + by;
  onPlace?.(line, pointAt(Math.min(Math.max(fix, 0), track.lat.length - 1)));
}

/** Past the end of the line, in its direction: a word further than a number. */
function labelAt({ gate, auto }: Gate) {
  const [[x, y], [otherX, otherY]] = gate.map(placed);
  const past = (auto ? 56 : 32) / Math.hypot(x - otherX, y - otherY);
  return [x + (x - otherX) * past, y + (y - otherY) * past];
}

function labelOf({ sector, auto }: Gate) {
  if (auto) return "Auto";
  return gates.length > 1 ? sector : undefined;
}

function nameOf({ sector, auto }: Gate) {
  if (auto) return "Start line, found automatically";
  return sector === 1 ? "Start line" : `Start of sector ${sector}`;
}
</script>

<template>
  <figure class="m-0 grid grid-cols-1 gap-2" :class="{ 'h-full': fill }">
    <svg
      ref="svg"
      :viewBox="`0 0 ${WIDTH} ${frame.height}`"
      class="block w-full rounded-lg bg-sunk"
      :class="{ 'cursor-crosshair': onPlace && gates.length === 0, 'h-full min-h-0': fill }"
      @pointerup="click"
    >
      <title>{{ run ? "The track, coloured by speed" : "The track, and where the car is" }}</title>
      <g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="10">
        <path :d="whole" :class="run ? 'stroke-line-strong' : 'stroke-faint'" />
        <path v-for="(d, shade) in shaded" :key="shade" :d :style="{ stroke: SHADES[shade] }" />
      </g>
      <g
        v-for="gate in gates"
        :key="gate.line"
        :tabindex="onPlace ? 0 : undefined"
        role="slider"
        :aria-readonly="!onPlace"
        :aria-label="nameOf(gate)"
        :aria-valuenow="Math.round(gate.distance)"
        :aria-valuetext="`${Math.round(gate.distance)} m into the lap`"
        class="group cursor-grab touch-none outline-none active:cursor-grabbing"
        :class="{ 'opacity-40': dragged?.line === gate.line, 'pointer-events-none': !onPlace }"
        @pointerdown="grab($event, gate.line)"
        @pointermove="drag"
        @pointerup="drop"
        @pointercancel="dragged = undefined"
        @keydown="step($event, gate)"
      >
        <title>{{ nameOf(gate) }}{{ onPlace ? ", drag to move it" : "" }}</title>
        <path
          v-for="width in [90, 10]"
          :key="width"
          :d="`M${gate.gate.map((point) => placed(point).join(' ')).join('L')}`"
          :stroke-width="width"
          stroke-linecap="round"
          :class="width === 90 ? 'stroke-transparent' : 'stroke-fg group-focus-visible:stroke-info'"
        />
        <text
          v-if="labelOf(gate)"
          :x="labelAt(gate)[0]"
          :y="labelAt(gate)[1]"
          text-anchor="middle"
          dominant-baseline="central"
          font-size="40"
          stroke-width="12"
          stroke-linejoin="round"
          paint-order="stroke"
          class="num fill-fg stroke-sunk font-semibold select-none"
        >
          {{ labelOf(gate) }}
        </text>
      </g>
      <circle
        v-if="dragged"
        :cx="placed(pointAt(dragged.fix))[0]"
        :cy="placed(pointAt(dragged.fix))[1]"
        r="22"
        stroke-width="8"
        class="pointer-events-none fill-none stroke-fg"
      />
      <circle
        v-if="dot"
        :cx="dot[0]"
        :cy="dot[1]"
        :r="car ? 26 : 16"
        :stroke-width="car ? 9 : 5"
        class="pointer-events-none"
        :class="car?.isOld ? 'fill-sunk stroke-muted' : 'fill-live stroke-screen'"
      />
    </svg>
    <figcaption v-if="scale" class="num flex items-center gap-2 text-sm text-faint">
      {{ formatValue(scale[0], 0) }}
      <span class="flex h-1 flex-1 overflow-hidden rounded-full">
        <i v-for="shade in SHADES" :key="shade" class="flex-1" :style="{ background: shade }" />
      </span>
      {{ formatValue(scale[1], 0) }} km/h
    </figcaption>
  </figure>
</template>
