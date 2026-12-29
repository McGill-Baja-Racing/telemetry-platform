<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query";
import { useElementSize } from "@vueuse/core";
import { computed, onMounted, ref, useTemplateRef } from "vue";
import { formatClock, formatLap } from "../../format.ts";
import { bindWheel } from "../chart/gestures.ts";
import { usePageChartView } from "../chart/useChartView.ts";
import { panBy, type Range } from "../chart/view.ts";
import type { Note } from "../notes/notes.ts";
import { readSamples } from "./queries.ts";
import { type Lap, lapAt, lapOf } from "./run.ts";

const { runId, signal, duration, laps, notes } = defineProps<{
  runId: string;
  signal: string;
  duration: number;
  laps: Lap[];
  notes: Note[];
}>();
const emit = defineEmits<{ note: [note: Note] }>();

const { data: samples } = useQuery({
  queryKey: ["overview", computed(() => runId), computed(() => signal)],
  queryFn: () => readSamples({ id: runId }, [signal], 500, null),
});

const pins = computed(() => notes.flatMap((note) => (note.at === null ? [] : [{ note, at: note.at }])));

const view = usePageChartView();
const strip = useTemplateRef("strip");
const { width } = useElementSize(strip);

type Grab = "move" | "start" | "end" | "select";
const EDGE_PX = { mouse: 6, pen: 6, touch: 16 };
const grabbed = ref<{ grab: Grab; from: number; to: number; shown: Range; moved: boolean }>();
const hovered = ref<Grab>("select");
const cursors: Record<Grab, string> = {
  move: "cursor-grab",
  start: "cursor-ew-resize",
  end: "cursor-ew-resize",
  select: "cursor-crosshair",
};

const cursor = computed(() =>
  grabbed.value?.grab === "move" ? "cursor-grabbing" : cursors[grabbed.value?.grab ?? hovered.value],
);

const picked = computed(() => {
  const found = view.view.value ? lapOf(laps, view.view.value) : undefined;
  return found?.whole ? found.index : -1;
});

const WIDTH = 1000;
const HEIGHT = 40;

const widthOf = (lap: Lap) => ((lap.end - lap.start) / duration) * width.value;

/** 2 for a lap's number and time, 1 for its number, 0 for nothing. */
function roomIn(px: number) {
  if (px > 56) return 2;
  return px >= 18 ? 1 : 0;
}

const usualRoom = computed(() => {
  const widths = laps.map(widthOf).sort((a, b) => a - b);
  return roomIn(widths[Math.floor(widths.length / 2)] ?? 0);
});

const area = computed(() => {
  const time = samples.value?.time ?? [];
  const values = samples.value?.values[signal] ?? [];
  const headroom = usualRoom.value ? 14 : 4;
  const max = values.reduce<number>((top, value) => Math.max(top, value ?? 0), 0);
  const min = values.reduce<number>((low, value) => Math.min(low, value ?? 0), 0);
  const xs: number[] = [];
  const ys: number[] = [];
  time.forEach((t, i) => {
    const value = values[i];
    if (value === null) return;
    xs.push((t / duration) * WIDTH);
    ys.push(HEIGHT - ((value - min) / (max - min || 1)) * (HEIGHT - headroom));
  });
  if (xs.length === 0) return "";
  const line = xs.map((x, i) => `${x.toFixed(1)} ${ys[i].toFixed(1)}`).join("L");
  return `M${xs[0].toFixed(1)} ${HEIGHT}L${line}L${xs.at(-1)?.toFixed(1)} ${HEIGHT}Z`;
});

const marked = computed(() => {
  const drag = grabbed.value;
  const [from, to] =
    drag?.grab === "select" ? [drag.from, drag.to].sort((a, b) => a - b) : (view.view.value ?? [0, 0]);
  return to > from ? { left: percent(from), width: percent(to - from) } : null;
});

function percent(seconds: number) {
  return `${(seconds / duration) * 100}%`;
}

function secondsAt(event: PointerEvent) {
  const box = strip.value?.getBoundingClientRect();
  if (!box) return 0;
  return Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1) * duration;
}

function grabAt(event: PointerEvent): Grab {
  const shown = view.view.value;
  const box = strip.value?.getBoundingClientRect();
  if (!shown || !box) return "select";
  const [left, right] = shown.map((seconds) => box.left + (seconds / duration) * box.width);
  const x = event.clientX;
  const edge = EDGE_PX[event.pointerType as keyof typeof EDGE_PX] ?? EDGE_PX.mouse;
  if (right - left < 3 * edge) return x >= left - edge && x <= right + edge ? "move" : "select";
  if (Math.abs(x - left) <= edge) return "start";
  if (Math.abs(x - right) <= edge) return "end";
  return x > left && x < right ? "move" : "select";
}

function press(event: PointerEvent) {
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
  const at = secondsAt(event);
  grabbed.value = { grab: grabAt(event), from: at, to: at, shown: view.shown.value, moved: false };
}

function move(event: PointerEvent) {
  const drag = grabbed.value;
  if (!drag) {
    hovered.value = grabAt(event);
    return;
  }
  const at = secondsAt(event);
  drag.to = at;
  drag.moved ||= Math.abs(at - drag.from) > duration / 500;
  const [from, to] = drag.shown;
  if (drag.grab === "move") view.show(panBy(drag.shown, at - drag.from, [0, duration]));
  if (drag.grab === "start") view.show([Math.min(at, to - view.minSpan), to]);
  if (drag.grab === "end") view.show([from, Math.max(at, from + view.minSpan)]);
}

function release() {
  const drag = grabbed.value;
  grabbed.value = undefined;
  if (!drag) return;
  const lap = laps[lapAt(laps, drag.from)];
  if (drag.moved && drag.grab === "select") view.show([drag.from, drag.to].sort((a, b) => a - b) as Range);
  else if (!drag.moved && lap) view.show([lap.start, lap.end]);
}

const lapTitle = (lap: Lap, index: number) =>
  `Lap ${index + 1}, ${formatLap(lap.end - lap.start)}`;

function lapLabel(lap: Lap, index: number) {
  const room = Math.min(usualRoom.value, roomIn(widthOf(lap)));
  if (room === 0) return "";
  return room === 1 ? `${index + 1}` : `${index + 1}  ${formatClock(lap.end - lap.start, false)}`;
}

onMounted(() => {
  if (strip.value) bindWheel(strip.value, view, () => [0, duration]);
});
</script>

<template>
  <div
    ref="strip"
    class="relative h-10 touch-none overflow-hidden rounded-md bg-sunk select-none"
    :class="cursor"
    @pointerdown="press"
    @pointermove="move"
    @pointerup="release"
    @pointercancel="grabbed = undefined"
  >
    <svg :viewBox="`0 0 ${WIDTH} ${HEIGHT}`" preserveAspectRatio="none" class="absolute inset-0 size-full" aria-hidden="true">
      <path :d="area" class="fill-faint/15 stroke-faint" stroke-width="1" vector-effect="non-scaling-stroke" />
    </svg>
    <button
      v-for="(lap, index) in laps"
      :key="lap.start"
      type="button"
      tabindex="-1"
      class="num absolute inset-y-0 flex items-start overflow-hidden border-l border-line-strong px-1 pt-0.75 text-left text-2xs leading-none font-medium whitespace-pre transition-colors hover:bg-hover"
      :class="[cursor, index === picked ? 'text-fg' : 'text-faint']"
      :style="{ left: percent(lap.start), width: percent(lap.end - lap.start) }"
      :title="lapTitle(lap, index)"
      :aria-label="lapTitle(lap, index)"
      @click="view.show([lap.start, lap.end])"
    >
      {{ lapLabel(lap, index) }}
    </button>
    <span
      v-if="marked"
      class="pointer-events-none absolute inset-y-0 rounded-sm bg-selected inset-ring inset-ring-fg/40"
      :style="marked"
    >
      <i class="absolute inset-y-3 left-0.75 w-0.5 rounded-full bg-fg/40" />
      <i class="absolute inset-y-3 right-0.75 w-0.5 rounded-full bg-fg/40" />
    </span>
    <!-- Its press stays its own: the strip would capture the pointer and take the click. -->
    <button
      v-for="{ note, at } in pins"
      :key="note.id"
      type="button"
      class="absolute bottom-0 flex h-5 w-4 -translate-x-1/2 cursor-pointer items-end justify-center pb-1 pointer-coarse:h-8 pointer-coarse:w-8"
      :style="{ left: `clamp(0.5rem, ${percent(at)}, 100% - 0.5rem)` }"
      :title="`${note.author} at ${formatClock(at)}: ${note.text}`"
      :aria-label="`Note by ${note.author} at ${formatClock(at)}`"
      @pointerdown.stop
      @click="emit('note', note)"
    >
      <span class="size-2 rounded-full bg-live ring-2 ring-sunk" />
    </button>
  </div>
</template>
