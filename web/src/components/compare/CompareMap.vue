<script setup lang="ts">
import { computed } from "vue";
import { indexAt } from "../chart/view.ts";
import type { Gate } from "../run/laps.ts";
import type { Lap, Outline, Track } from "../run/run.ts";
import TrackMap from "../run/TrackMap.vue";
import { type Axis, secondsAt } from "./align.ts";

/**
 * The track of the first lap, with where the cars are at the position `at` of the charts' axis: one
 * place by distance, one per lap by time. `gates` are the lines on the first lap's track.
 */
const { sides, gates, axis, at } = defineProps<{
  sides: readonly [{ lap: Lap; track: Track }, { lap: Lap; track: Track }];
  gates: Gate[];
  axis: Axis;
  at: number;
}>();

const outline = computed((): Outline => {
  const { lap, track } = sides[0];
  const [from, to] = [indexAt(track.time, lap.start), indexAt(track.time, lap.end) + 1];
  const lat = track.lat.slice(from, to);
  return { lat, lon: track.lon.slice(from, to), starts: lat.map((_, i) => i === 0) };
});

function placeOf(side: number, seconds: number, color: string) {
  const { track } = sides[side];
  const fix = indexAt(track.time, seconds);
  return { lat: track.lat[fix], lon: track.lon[fix], color };
}

const dots = computed(() => {
  const [first, second] = secondsAt(axis, sides, at);
  const ahead = placeOf(0, first, "live");
  return axis === "time" ? [placeOf(1, second, "muted"), ahead] : [ahead];
});
</script>

<template>
  <!-- Keyed by lap, or the map would leave room around the next one, as it does for a growing track. -->
  <div class="h-48 @4xl:h-64">
    <TrackMap :key="sides[0].lap.start" :track="outline" :gates :dots fill />
  </div>
</template>
