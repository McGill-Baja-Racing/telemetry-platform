<script setup lang="ts">
import { computed } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { errorText } from "../../api.ts";
import { formatDays } from "../../format.ts";
import { useRunViews } from "../run/views.ts";
import UiIssue from "../ui/UiIssue.vue";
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
  /** What the team's sensors measure, such as "brake pressure". */
  sensor?: string;
  /** What else to know about the day's readings, before using them. */
  lines?: string[];
}>();

const { name: view } = useRunViews();
onBeforeRouteLeave(({ name }) => {
  if (name === "/runs/[id]") view.value = team;
});

const plural = (count: number, word: string) => (count === 1 ? word : `${word}s`);
const empty = computed(() => day.runs.length === day.without);
const missing = computed(() => {
  const { runs, without, daysSince } = day;
  if (empty.value) return [`No ${sensor} on this day`];
  return [
    ...(without ? [`No ${sensor} in ${without} of the ${runs.length} runs`] : []),
    ...(daysSince && sensor
      ? [`No ${sensor} on the ${daysSince === 1 ? "" : `${daysSince} `}test ${plural(daysSince, "day")} since`]
      : []),
  ];
});
</script>

<template>
  <UiPage :title="team">
    <template #actions>
      <UiSelect
        v-if="day.day"
        v-model="day.day"
        label="Day"
        :options="day.days.map((each) => ({ label: formatDays([each, each]), value: each }))"
      />
    </template>
    <template v-if="day.day" #details>
      <p v-for="line in empty ? missing : [...missing, ...lines]" :key="line" class="text-muted">{{ line }}</p>
    </template>

    <UiIssue v-if="day.error" tone="crit" title="The day could not be loaded" :effect="errorText(day.error)" />
    <p v-else-if="day.loaded && !day.day" class="text-faint">No run with GPS time yet</p>
    <slot v-else-if="!empty" />
  </UiPage>
</template>
