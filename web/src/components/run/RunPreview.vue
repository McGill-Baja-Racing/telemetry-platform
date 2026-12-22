<script setup lang="ts">
import { ChevronRight, Download } from "@lucide/vue";
import { computed } from "vue";
import { allSignals, csvPath, useFormats } from "../export/formats.ts";
import UiButton from "../ui/UiButton.vue";
import UiKeyValues from "../ui/UiKeyValues.vue";
import { useRun } from "./queries.ts";
import RunName from "./RunName.vue";
import { type Lap, runFacts } from "./run.ts";
import TrackMap from "./TrackMap.vue";

/** The run picked in the list: its track, when, how long and how far, and its laps. */
const { run } = defineProps<{
  run: { id: number; name: string; startedAt: string; endedAt: string; gpsTime: boolean };
}>();

const loaded = useRun(() => String(run.id));
const { hasTrack, distance, startLine } = loaded;
const { data: track, isError: trackFailed } = loaded.track;
const laps = computed<Lap[]>(() => loaded.laps.data.value?.laps ?? []);
const gate = computed(() => loaded.laps.data.value?.gate ?? null);
const facts = computed(() => runFacts(run, distance.value, laps.value));
const { data: formats } = useFormats();
const downloads = computed(() => [allSignals, ...(formats.value ?? [])].slice(0, 3));
const trackState = computed(() => {
  if (trackFailed.value) return "The track could not be loaded";
  return track.value ? "No GPS track of the car moving" : "Loading the track";
});
</script>

<template>
  <aside class="grid content-start gap-4" aria-label="Selected run">
    <TrackMap v-if="track && hasTrack" :track :range="null" :cursor="null" :gate @pick="startLine = $event" />
    <div v-else class="grid aspect-video place-items-center rounded-lg bg-sunk text-sm text-faint">
      {{ trackState }}
    </div>
    <RunName :run tag="h2" />
    <UiKeyValues :items="facts" />
    <p v-if="hasTrack && !gate" class="text-sm text-faint">Click the track to set the start line</p>
    <UiButton variant="primary" :to="`/runs/${run.id}`" class="justify-center">Open run</UiButton>
    <div class="grid gap-0.5">
      <span class="pb-1 text-sm text-faint">Download</span>
      <UiButton
        v-for="format in downloads"
        :key="format.id"
        variant="quiet"
        :href="csvPath({ runs: String(run.id), format: String(format.id) })"
        class="-mx-3 text-fg"
      >
        <Download />{{ format.name }}
      </UiButton>
      <UiButton variant="quiet" size="sm" :to="{ path: '/export', query: { runs: String(run.id) } }" class="-ml-2.5 justify-self-start">
        Other formats<ChevronRight />
      </UiButton>
    </div>
  </aside>
</template>
