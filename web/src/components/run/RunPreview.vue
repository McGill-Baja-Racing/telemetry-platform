<script setup lang="ts">
import { ChevronRight, Download } from "@lucide/vue";
import { computed } from "vue";
import { allSignals, csvPath, useFormats } from "../export/formats.ts";
import UiButton from "../ui/UiButton.vue";
import UiFacts from "../ui/UiFacts.vue";
import { useRun } from "./queries.ts";
import RunName from "./RunName.vue";
import { trackFacts } from "./run.ts";
import TrackMap from "./TrackMap.vue";

/**
 * The run picked in the list: its name, its track, how far it went with its laps, and its
 * downloads, each at the same height from run to run. While runs are `ticked`, opening this one is
 * no longer the main action.
 */
const { run, ticked } = defineProps<{ run: { id: number; name: string }; ticked: boolean }>();

const loaded = useRun(() => String(run.id));
const { hasTrack, distance, laps, gates, place } = loaded;
const { data: track, isError: trackFailed } = loaded.track;
const facts = computed(() => trackFacts(distance.value, laps.value));
const { data: formats } = useFormats();
const downloads = computed(() => [allSignals, ...(formats.value ?? [])].slice(0, 3));
const trackState = computed(() => {
  if (trackFailed.value) return "The track could not be loaded";
  return track.value ? "No GPS track of the car moving" : "Loading the track";
});
</script>

<template>
  <aside class="grid content-start gap-4" aria-label="Selected run">
    <RunName :key="run.id" :run tag="h2" class="min-h-8 content-center" />
    <UiButton :variant="ticked ? 'default' : 'primary'" :to="`/runs/${run.id}`" class="justify-center">
      Open run
    </UiButton>
    <div class="h-53">
      <!-- Keyed: a filled map holds its frame, which must not be the last run's. -->
      <TrackMap v-if="track && hasTrack" :key="run.id" fill :track :gates @place="place" />
      <div v-else class="grid h-full place-items-center rounded-lg bg-sunk text-sm text-faint">
        {{ trackState }}
      </div>
    </div>
    <UiFacts :items="facts" class="min-h-5" />
    <div class="grid gap-0.5">
      <span class="pb-1 text-sm text-faint">Download CSV</span>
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
