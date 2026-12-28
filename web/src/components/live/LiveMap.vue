<script setup lang="ts">
import type { LivePlace } from "server";
import { computed } from "vue";
import { formatValue } from "../../format.ts";
import type { Gate } from "../run/laps.ts";
import type { Outline, Point } from "../run/run.ts";
import TrackMap from "../run/TrackMap.vue";
import UiStatus from "../ui/UiStatus.vue";
import UiValue from "../ui/UiValue.vue";
import { whereabouts } from "./whereabouts.ts";

/** Where the car is on the ground it has driven, and whether it moves, as large as a chart. */
const { place, track, silentSeconds, startLine, speed } = defineProps<{
  place: LivePlace;
  track: Outline;
  silentSeconds: number;
  startLine?: Point[];
  /** Whether to write the speed, for a view that does not show it. */
  speed?: boolean;
}>();

const situation = computed(() => whereabouts(place, silentSeconds));
const car = computed(() => ({ ...place, isOld: situation.value.lastSeen !== undefined }));
const gates = computed((): Gate[] =>
  startLine ? [{ line: 0, sector: 1, distance: 0, gate: startLine }] : [],
);
</script>

<template>
  <section class="flex flex-col gap-2" aria-label="Where the car is">
    <div class="flex h-5 items-center justify-between gap-3">
      <UiStatus v-if="place.stopped || car.isOld" :tone="car.isOld ? 'off' : 'warn'" class="text-xl">
        <span class="text-fg">{{ situation.words }}</span>
      </UiStatus>
      <strong v-else class="text-xl font-medium">{{ situation.words }}</strong>
      <span v-if="situation.lastSeen" class="truncate text-sm text-muted">{{ situation.lastSeen }}</span>
      <UiValue v-else-if="speed && !place.stopped" :value="formatValue(place.speed, 0)" unit="km/h" class="text-2xl font-semibold" />
    </div>
    <TrackMap class="min-h-0 flex-1" fill :track :car :gates />
  </section>
</template>
