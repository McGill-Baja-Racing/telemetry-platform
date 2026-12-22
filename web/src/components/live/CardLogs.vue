<script setup lang="ts">
import { Pencil } from "@lucide/vue";
import { useQuery } from "@tanstack/vue-query";
import { type InferResponseType, parseResponse } from "hono/client";
import { computed, ref } from "vue";
import { client } from "../../api.ts";
import { formatValue } from "../../format.ts";
import type { Column, Tone } from "../ui/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiStatus from "../ui/UiStatus.vue";
import UiTable from "../ui/UiTable.vue";
import { logTitle } from "./logName.ts";
import RenameLog from "./RenameLog.vue";

/** The finished logs on the car's SD card, whether each one is here, and their names to change. */
const { data: logs } = useQuery({
  queryKey: ["card"],
  queryFn: () => parseResponse(client.api.collector.logs.$get()),
  refetchInterval: 10_000,
});

type Log = InferResponseType<typeof client.api.collector.logs.$get>[number];
const states: Record<Log["state"], { tone: Tone; word: string }> = {
  collected: { tone: "ok", word: "Collected" },
  waiting: { tone: "info", word: "Waiting" },
  failed: { tone: "crit", word: "Could not be read" },
  empty: { tone: "off", word: "Empty" },
};
const columns: Column[] = [
  { key: "name", label: "Log", fill: true },
  { key: "size", label: "Size", align: "right", optional: true },
  { key: "state", label: "State" },
  { key: "rename", label: "" },
];

const FIRST = 10;
const all = ref(false);
const rows = computed(() => (all.value ? logs.value : logs.value?.slice(0, FIRST)) ?? []);
const renaming = ref<string | null>(null);
</script>

<template>
  <p v-if="logs?.length === 0" class="text-faint">No finished log on the card</p>
  <template v-else>
    <UiTable :columns :rows :row-key="(log) => log.name">
      <template #cell-name="{ row }">
        <span class="font-mono text-xs">{{ logTitle(row.name) }}</span>
      </template>
      <template #cell-size="{ row }">{{ formatValue(row.sizeBytes / 1e6, 1) }} MB</template>
      <template #cell-state="{ row }">
        <UiStatus :tone="states[row.state].tone">{{ states[row.state].word }}</UiStatus>
      </template>
      <template #cell-rename="{ row }">
        <UiIconButton :label="`Rename ${logTitle(row.name)}`" size="sm" class="-my-1.5" @click="renaming = row.name">
          <Pencil />
        </UiIconButton>
      </template>
    </UiTable>
    <UiButton v-if="logs && logs.length > FIRST && !all" variant="quiet" class="justify-self-start" @click="all = true">
      Show all {{ logs.length }}
    </UiButton>
  </template>
  <RenameLog v-model:file="renaming" />
</template>
