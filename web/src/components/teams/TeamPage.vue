<script setup lang="ts">
import { computed } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { useRunViews } from "../run/views.ts";
import UiLoading from "../ui/UiLoading.vue";
import UiPage from "../ui/UiPage.vue";
import UiSelect from "../ui/UiSelect.vue";
import type { TeamDay } from "./teamDay.ts";

/**
 * The frame of a team's page: the day it shows, what the car did not record that day, then the
 * team's figures and tables in the slot. A run opened from here shows this team's charts.
 */
const { team, day, sensor, lines = [] } = defineProps<{
  team: string;
  day: TeamDay;
  sensor?: string;
  lines?: string[];
}>();

const { name: view } = useRunViews();
onBeforeRouteLeave(({ name }) => {
  if (name === "/runs/[id]") view.value = team;
});

const empty = computed(() => day.runs.length > 0 && day.runs.length === day.without);
const missing = computed(() => {
  const { runs, without, daysSince } = day;
  if (empty.value) return [`No ${sensor} on this day`];
  return [
    ...(without ? [`No ${sensor} in ${without} of the ${runs.length} runs`] : []),
    ...(daysSince && sensor
      ? [
          `No ${sensor} on the ${daysSince === 1 ? "test day" : `${daysSince} test days`} after this one`,
        ]
      : []),
  ];
});
const notes = computed(() => (empty.value ? missing.value : [...missing.value, ...lines]));
</script>

<template>
  <UiPage :title="team">
    <template #actions>
      <UiSelect
        v-if="day.day"
        v-model="day.day"
        label="Day"
        :options="day.days"
      />
    </template>
    <template v-if="day.day && notes.length" #details>
      <div class="flex flex-wrap gap-x-6 gap-y-1">
        <p v-for="line in notes" :key="line" class="text-muted">{{ line }}</p>
      </div>
    </template>

    <UiLoading v-if="!day.loaded && !empty" what="the day" :error="day.error" @retry="day.retry()" />
    <p v-else-if="!day.day" class="text-faint">No run with GPS time yet</p>
    <slot v-else-if="!empty" />
  </UiPage>
</template>
