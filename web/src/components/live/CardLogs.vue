<script setup lang="ts">
import { Pencil } from "@lucide/vue";
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import { dateOf } from "../../composables/useCars.ts";
import { formatClock, formatValue } from "../../format.ts";
import { useRecordings } from "../run/queries.ts";
import { durationOf, nameStyle } from "../run/run.ts";
import type { Column } from "../ui/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiLoading from "../ui/UiLoading.vue";
import UiStatus from "../ui/UiStatus.vue";
import UiTable from "../ui/UiTable.vue";
import { logStates, useCardLogs } from "./cardLogs.ts";
import { logTitle } from "./logName.ts";
import RenameLog from "./RenameLog.vue";

const { short } = defineProps<{ short?: boolean }>();
const { logs: onCard, error, refetch } = useCardLogs();
const { data: runs } = useRecordings();

const columns: Column[] = [
  { key: "name", label: "Name", fill: true },
  { key: "duration", label: "Duration", align: "right" },
  { key: "size", label: "Size", align: "right", optional: "wide" },
  { key: "state", label: "State" },
  { key: "rename", label: "" },
];

/** Newest first: a log on its way comes before the runs, and one that gave no run after them. */
const logs = computed(() => {
  const byId = new Map(runs.value?.map((run) => [run.id, run]));
  return onCard.value
    ?.map((log) => {
      const run = byId.get(log.runId ?? 0);
      const date = run ? Date.parse(dateOf(run)) : 0;
      return { ...log, run, date: log.state === "waiting" ? Number.POSITIVE_INFINITY : date };
    })
    .toSorted((a, b) => b.date - a.date);
});

const FIRST = 5;
const all = ref(false);
const rows = computed(() => (all.value ? logs.value : logs.value?.slice(0, FIRST)) ?? []);
const renaming = ref<string>();
</script>

<template>
  <UiLoading v-if="!logs" what="the logs on the car" :error @retry="refetch()" />
  <p v-else-if="logs.length === 0" class="text-faint">No finished log on the card</p>
  <template v-else>
    <UiTable :columns :rows :row-key="(log) => log.name">
      <template #cell-name="{ row }">
        <component :is="row.runId ? RouterLink : 'span'" :to="`/runs/${row.runId}`" :class="[nameStyle(row.name), { 'hover:underline': row.runId }]">
          {{ logTitle(row.name) }}
        </component>
      </template>
      <template #cell-duration="{ row }">{{ row.run && formatClock(durationOf(row.run), false) }}</template>
      <template #cell-size="{ row }">{{ formatValue(row.sizeBytes / 1e6, 1) }} MB</template>
      <template #cell-state="{ row }">
        <span v-if="row.state === 'collected'" class="text-muted">{{ logStates.collected.word }}</span>
        <UiStatus v-else :tone="logStates[row.state].tone">{{ logStates[row.state].word }}</UiStatus>
      </template>
      <template #cell-rename="{ row }">
        <UiIconButton :label="`Rename ${logTitle(row.name)}`" size="sm" class="-my-1.5" @click="renaming = row.name">
          <Pencil />
        </UiIconButton>
      </template>
    </UiTable>
    <UiButton v-if="logs.length > FIRST && !all && !short" variant="quiet" size="sm" class="-ml-2.5 justify-self-start" @click="all = true">
      Show all {{ logs.length }}
    </UiButton>
  </template>
  <RenameLog v-if="renaming" :file="renaming" @close="renaming = undefined" />
</template>
