<script setup lang="ts">
import { computed } from "vue";
import { formatValue } from "../../format.ts";
import { indexAt, type Range } from "../chart/view.ts";
import UiSetting from "../ui/UiSetting.vue";
import type { Gate } from "./laps.ts";
import { bestLap, equalSectors, type Lap, lapAt, type Point, type Track } from "./run.ts";
import TrackMap from "./TrackMap.vue";

/** A run's map, how far into it the car is at `cursor` seconds, and how many sectors its laps have. */
const { track, laps, gates, range, cursor, lapsRead } = defineProps<{
  track: Track;
  laps: Lap[];
  gates: Gate[];
  range: Range | null;
  cursor: number;
  lapsRead: boolean;
}>();
const lines = defineModel<Point[]>("lines", { required: true });
const emit = defineEmits<{ place: [line: number, point: Point] }>();

const distanceAt = (seconds: number) => track.distance[indexAt(track.time, seconds)] ?? 0;

const where = computed(() => {
  const index = lapAt(laps, cursor);
  if (index < 0) return `${formatValue(distanceAt(cursor) / 1000, 2)} km into the run`;
  return `${Math.round(distanceAt(cursor) - distanceAt(laps[index].start))} m into lap ${index + 1}`;
});

const best = computed(() => bestLap(laps));
const sectors = computed({
  get: () => String(gates.length),
  set: (count) => {
    if (!best.value) return;
    lines.value = [lines.value[0], ...equalSectors(track, best.value, Number(count))];
  },
});
</script>

<template>
  <TrackMap :track :range :cursor :gates @place="(line, point) => emit('place', line, point)" />
  <p class="num text-muted">{{ gates.length || !lapsRead ? where : "Click the track to set the start line" }}</p>
  <UiSetting
    v-if="best"
    v-model="sectors"
    label="Sectors"
    :options="[
      { label: 'None', value: '1' },
      { label: '2', value: '2' },
      { label: '3', value: '3' },
      { label: '4', value: '4' },
    ]"
  />
</template>
