<script setup lang="ts">
import { computed } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { useRunViews } from "../run/views.ts";
import UiLoading from "../ui/UiLoading.vue";
import UiPage from "../ui/UiPage.vue";
import UiSelect from "../ui/UiSelect.vue";
import type { TeamDay } from "./teamDay.ts";

const { team, day, sensor, source } = defineProps<{
  team: string;
  day: TeamDay;
  sensor?: string;
  source?: string;
}>();

const { name: view } = useRunViews();
onBeforeRouteLeave(({ name }) => {
  if (name === "/runs/[id]") view.value = team;
});

const empty = computed(() => day.runs.length > 0 && day.runs.length === day.without);
const gaps = computed(() => {
  const { runs, without, daysSince } = day;
  if (empty.value) return "on this day";
  const after = daysSince === 1 ? "test day" : `${daysSince} test days`;
  return [
    ...(without ? [`in ${without} of the ${runs.length} runs`] : []),
    ...(daysSince ? [`on the ${after} after this one`] : []),
  ].join(" or ");
});
const detail = computed(() => {
  if (!gaps.value) return source;
  return source ? `${source}, none ${gaps.value}` : `No ${sensor} ${gaps.value}`;
});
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
    <template v-if="day.day && detail" #details><p class="text-muted">{{ detail }}</p></template>

    <UiLoading v-if="!day.loaded && !empty" what="the day" :error="day.error" @retry="day.retry()" />
    <p v-else-if="!day.day" class="text-faint">No run with GPS time yet</p>
    <slot v-else-if="!empty" />
  </UiPage>
</template>
