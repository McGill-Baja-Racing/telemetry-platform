<script setup lang="ts">
import { computed } from "vue";
import { formatValue } from "../../format.ts";
import { indexAt, type Range } from "../chart/view.ts";
import type { Gate } from "./laps.ts";
import { type Lap, lapAt, type Point, type Track } from "./run.ts";
import TrackMap from "./TrackMap.vue";

/** A run's map with the car at `cursor` seconds, and how far into the run or the lap `at` is. */
const { track, laps, gates, range, cursor, at, lapsRead } = defineProps<{
  track: Track;
  laps: Lap[];
  gates: Gate[];
  range: Range | null;
  cursor: number;
  /** The moment pointed at, in seconds. */
  at: number | null;
  lapsRead: boolean;
}>();
const emit = defineEmits<{ place: [line: number, point: Point] }>();

const distanceAt = (seconds: number) => track.distance[indexAt(track.time, seconds)] ?? 0;

const where = computed(() => {
  if (at === null) return "";
  const index = lapAt(laps, at);
  if (index < 0) return `${formatValue(distanceAt(at) / 1000, 2)} km into the run`;
  return `${Math.round(distanceAt(at) - distanceAt(laps[index].start))} m into lap ${index + 1}`;
});
</script>

<template>
  <div class="grid grid-cols-1 gap-2">
    <TrackMap :track :range :cursor :gates @place="(line, point) => emit('place', line, point)" />
    <p class="num min-h-5 text-muted">
      {{ gates.length || !lapsRead ? where : "Click the track to set the start line" }}
    </p>
  </div>
</template>
