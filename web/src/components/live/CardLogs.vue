<script setup lang="ts">
import { Pencil } from "@lucide/vue";
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import { formatValue } from "../../format.ts";
import { nameStyle } from "../run/run.ts";
import type { Column } from "../ui/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiStatus from "../ui/UiStatus.vue";
import UiTable from "../ui/UiTable.vue";
import { logStates, useCardLogs } from "./cardLogs.ts";
import { logTitle } from "./logName.ts";
import RenameLog from "./RenameLog.vue";

/** The finished logs on the car's SD card, whether each one is here, and their names to change. */
const { logs } = useCardLogs();

const columns: Column[] = [
  { key: "name", label: "Log", fill: true },
  { key: "size", label: "Size", align: "right", optional: true },
  { key: "state", label: "State" },
  { key: "rename", label: "" },
];

const FIRST = 5;
const all = ref(false);
const rows = computed(() => (all.value ? logs.value : logs.value?.slice(0, FIRST)) ?? []);
const renaming = ref<string | null>(null);
</script>

<template>
  <p v-if="logs?.length === 0" class="text-faint">No finished log on the card</p>
  <template v-else>
    <UiTable :columns :rows :row-key="(log) => log.name">
      <template #cell-name="{ row }">
        <component :is="row.runId ? RouterLink : 'span'" :to="`/runs/${row.runId}`" :class="[nameStyle(row.name), { 'hover:underline': row.runId }]">
          {{ logTitle(row.name) }}
        </component>
      </template>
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
    <UiButton v-if="logs && logs.length > FIRST && !all" variant="quiet" size="sm" class="-ml-2.5 justify-self-start" @click="all = true">
      Show all {{ logs.length }}
    </UiButton>
  </template>
  <RenameLog v-model:file="renaming" />
</template>
