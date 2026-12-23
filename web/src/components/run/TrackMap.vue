<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";
import { formatValue } from "../../format.ts";
import { MAX_SPAN_SECONDS } from "../chart/gaps.ts";
import { indexAt } from "../chart/view.ts";
import type { Gate } from "./queries.ts";
import { type Point, speedByPlace, speedScale, type Track, trackExtent } from "./run.ts";

/**
 * The GPS track of a run, north up, with the shown range coloured by speed, the car at the cursor
 * and the lines that cut its laps. A click places the start line while there is none; then every
 * line moves by dragging it, or with the arrow keys.
 */
const {
  track,
  range = null,
  cursor = null,
  gates = [],
} = defineProps<{
  track: Track;
  /** Seconds from the start of the run; the whole run when null. */
  range?: [number, number] | null;
  cursor?: number | null;
  gates?: Gate[];
}>();
const emit = defineEmits<{ place: [line: number, point: Point] }>();

const svg = useTemplateRef("svg");
const WIDTH = 1000;
const PAD = 40;
/** Shades from slow to fast, all of GPS speed's own colour. */
const SHADES = Array.from({ length: 8 }, (_, i) => {
  const share = Math.round(28 + (72 * i) / 7);
  return `color-mix(in oklab, var(--color-drivers) ${share}%, var(--color-sunk))`;
});

/** Degrees to map units. */
const frame = computed(() => {
  const { south, north, west, shrink, size } = trackExtent(track);
  const scale = (WIDTH - 2 * PAD) / size;
  const height = Math.min(Math.max((north - south) * scale + 2 * PAD, 300), 1400);
  return { north, west, shrink, scale, height };
});

function toMap({ lat, lon }: Point) {
  const { west, north, shrink, scale } = frame.value;
  return [PAD + (lon - west) * shrink * scale, PAD + (north - lat) * scale];
}

const pointAt = (fix: number) => ({ lat: track.lat[fix], lon: track.lon[fix] });
/** Each fix on the map, and whether GPS dropped out before it. */
const fixes = computed(() =>
  track.time.map((time, i) => ({
    at: toMap(pointAt(i))
      .map((value) => value.toFixed(1))
      .join(" "),
    apart: i === 0 || time - track.time[i - 1] > MAX_SPAN_SECONDS,
  })),
);

const whole = computed(() => fixes.value.map(({ at, apart }) => (apart ? "M" : "L") + at).join(""));
const scale = computed(() => speedScale(track));
/** One path per shade. */
const shaded = computed(() => {
  const last = track.time.length - 1;
  const [from, to] = range ? range.map((seconds) => indexAt(track.time, seconds)) : [0, last];
  const [slow, fast] = scale.value;
  const paths = SHADES.map(() => "");
  speedByPlace(track, from, to).forEach((speed, i) => {
    const { at, apart } = fixes.value[from + i];
    if (i === 0 || apart) return;
    const shade = Math.floor(((speed - slow) / (fast - slow)) * SHADES.length);
    const line = `M${fixes.value[from + i - 1].at}L${at}`;
    paths[Math.min(Math.max(shade, 0), SHADES.length - 1)] += line;
  });
  return paths;
});
const car = computed(() =>
  cursor === null ? null : toMap(pointAt(indexAt(track.time, cursor))),
);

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
  const { west, north, shrink, scale } = frame.value;
  return { lat: north - (y - PAD) / scale, lon: west + (x - PAD) / (shrink * scale) };
}

function click(event: PointerEvent) {
  if (gates.length === 0) emit("place", 0, pointUnder(event));
}

function grab(event: PointerEvent, line: number) {
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
  dragged.value = { line, fix: closestFix(pointUnder(event)) };
}

function drag(event: PointerEvent) {
  if (dragged.value) dragged.value.fix = closestFix(pointUnder(event));
}

function drop() {
  if (dragged.value) emit("place", dragged.value.line, pointAt(dragged.value.fix));
  dragged.value = undefined;
}

/** About 5 m at a time, along the way the car drives. */
function step(event: KeyboardEvent, { line, gate: [a, b] }: Gate) {
  const by = { ArrowRight: 3, ArrowUp: 3, ArrowLeft: -3, ArrowDown: -3 }[event.key];
  if (!by) return;
  event.preventDefault();
  const fix = closestFix({ lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 }) + by;
  emit("place", line, pointAt(Math.min(Math.max(fix, 0), track.time.length - 1)));
}

/** Past the end of the line, in its direction: a word further than a number. */
function labelAt({ gate, auto }: Gate) {
  const [[x, y], [otherX, otherY]] = gate.map(toMap);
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
  <figure class="m-0 grid grid-cols-1 gap-2">
    <svg
      ref="svg"
      :viewBox="`0 0 ${WIDTH} ${frame.height}`"
      class="block w-full rounded-lg bg-sunk"
      :class="{ 'cursor-crosshair': gates.length === 0 }"
      @pointerup="click"
    >
      <title>The track, coloured by speed</title>
      <g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="10">
        <path :d="whole" class="stroke-line-strong" />
        <path v-for="(d, shade) in shaded" :key="shade" :d :style="{ stroke: SHADES[shade] }" />
      </g>
      <g
        v-for="gate in gates"
        :key="gate.line"
        tabindex="0"
        role="slider"
        :aria-label="nameOf(gate)"
        :aria-valuenow="Math.round(gate.distance)"
        :aria-valuetext="`${Math.round(gate.distance)} m into the lap`"
        class="group cursor-grab touch-none outline-none active:cursor-grabbing"
        :class="{ 'opacity-40': dragged?.line === gate.line }"
        @pointerdown="grab($event, gate.line)"
        @pointermove="drag"
        @pointerup="drop"
        @pointercancel="dragged = undefined"
        @keydown="step($event, gate)"
      >
        <title>{{ nameOf(gate) }}, drag to move it</title>
        <path
          v-for="width in [90, 10]"
          :key="width"
          :d="`M${gate.gate.map((point) => toMap(point).join(' ')).join('L')}`"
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
        :cx="toMap(pointAt(dragged.fix))[0]"
        :cy="toMap(pointAt(dragged.fix))[1]"
        r="22"
        stroke-width="8"
        class="pointer-events-none fill-none stroke-fg"
      />
      <circle v-if="car" :cx="car[0]" :cy="car[1]" r="16" stroke-width="5" class="pointer-events-none fill-live stroke-screen" />
    </svg>
    <figcaption class="num flex items-center gap-2 text-sm text-faint">
      {{ formatValue(scale[0], 0) }}
      <span class="flex h-1 flex-1 overflow-hidden rounded-full">
        <i v-for="shade in SHADES" :key="shade" class="flex-1" :style="{ background: shade }" />
      </span>
      {{ formatValue(scale[1], 0) }} km/h
    </figcaption>
  </figure>
</template>
