<script setup lang="ts">
import { computed } from "vue";
import { formatLap, localDay, shortDay, timeFormat } from "../../format.ts";
import { bestLap, type Lap, RUN_SEARCH } from "../run/run.ts";
import type { Option } from "../ui/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiIssue from "../ui/UiIssue.vue";
import UiSelect from "../ui/UiSelect.vue";
import UiValue from "../ui/UiValue.vue";

/**
 * One of the two sides compared: the pickers of its run and lap, who drove and when, the time of the
 * lap or of the run, and why it has no lap. Without a `number`, the whole run is compared.
 */
const { id, runs, run, laps, number, time, problem } = defineProps<{
  id?: string;
  runs: (Option & { group?: string })[];
  run?: { startedAt: string; gpsTime: boolean; driver?: string | null };
  laps: Lap[];
  number?: number;
  time?: string;
  problem?: string;
}>();
const emit = defineEmits<{ run: [id: string]; lap: [number: number] }>();

const placeholder = computed(() => (id && !problem ? "Loading…" : "Pick a run"));
const name = computed(() => runs.find(({ value }) => value === id)?.label ?? placeholder.value);

const detail = computed(() => {
  if (!run) return "";
  const when = run.gpsTime
    ? [shortDay(localDay(run.startedAt)), timeFormat.format(Date.parse(run.startedAt))]
    : ["No GPS time"];
  return [run.driver, ...when].filter(Boolean).join(", ");
});

const lapOptions = computed(() => {
  const best = bestLap(laps);
  return laps.map((lap, index) => {
    const lapTime = formatLap(lap.end - lap.start);
    return {
      label: `Lap ${index + 1}`,
      value: String(index + 1),
      aside: lap === best ? `best ${lapTime}` : lapTime,
    };
  });
});

function pickRun(picked: string | undefined) {
  if (picked) emit("run", picked);
}

function pickLap(value: string | undefined) {
  if (value) emit("lap", Number(value));
}
</script>

<template>
  <div class="grid content-start gap-1.5 py-3">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <div class="flex w-full min-w-0 gap-2 @md:w-auto @md:flex-1">
        <UiSelect
          :aria-label="`Run, ${name}`"
          :placeholder
          :search-by="RUN_SEARCH"
          :options="runs"
          :model-value="id"
          @update:model-value="pickRun"
        />
        <UiSelect
          v-if="laps.length"
          :aria-label="`Lap, ${number ?? 'whole run'}`"
          placeholder="Whole run"
          class="flex-none"
          :options="lapOptions"
          :model-value="number ? String(number) : undefined"
          @update:model-value="pickLap"
        />
      </div>
      <UiValue :value="time ?? ''" class="min-h-6 text-3xl font-semibold @max-md:order-last" />
      <p class="min-h-4.5 min-w-0 flex-1 truncate text-sm text-faint @md:flex-none @md:basis-full">{{ detail }}</p>
    </div>
    <UiIssue v-if="problem" :title="problem">
      <UiButton v-if="run && laps.length === 0" size="sm" :to="`/runs/${id}`">Open run</UiButton>
    </UiIssue>
  </div>
</template>
