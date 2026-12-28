<script setup lang="ts">
import type { LiveLaps } from "server";
import { computed } from "vue";
import { formatChange, formatClock, formatLap } from "../../format.ts";
import { lapGap } from "../run/run.ts";
import UiFigures from "../ui/UiFigures.vue";

/** The laps of the recording in progress, as the car drives them. */
const { laps } = defineProps<{ laps: LiveLaps }>();

const shown = (seconds: number | null, format = formatLap) =>
  seconds === null ? "–" : format(seconds);

const whole = (seconds: number) => ({ start: 0, end: seconds });

const items = computed(() => {
  const { count, atLeast, current, last, best } = laps;
  const gap = last !== null && best !== null && lapGap(whole(last), whole(best));
  return [
    { label: "This lap", value: shown(current, (seconds) => formatClock(seconds, false)) },
    { label: "Last lap", value: shown(last), change: gap ? `${formatChange(gap, 1)} s vs best` : "" },
    { label: "Best lap", value: shown(best) },
    { label: "Laps", value: `${count}`, unit: atLeast ? "or more" : undefined },
  ];
});
</script>

<template>
  <UiFigures :items />
</template>
