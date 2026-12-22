<script setup lang="ts" generic="Row extends { run: number } & Partial<Moment>">
import { computed } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { timeFormat } from "../../format.ts";
import UiSection from "../ui/UiSection.vue";
import UiTable from "../ui/UiTable.vue";
import { type Moment, momentLink, type TeamColumn, type TeamDay } from "./teamDay.ts";

/**
 * A table of a team's page: a row for a run, or for a moment of one, which it opens. A slot named
 * after a column's key draws its cells.
 */
const { title, day, columns, rows } = defineProps<{
  title: string;
  day: TeamDay;
  columns: TeamColumn<Row>[];
  rows: Row[];
}>();
defineSlots<Record<string, (props: { row: Row }) => unknown>>();

const router = useRouter();
const runs = computed(() => new Map(day.runs.map((run) => [run.id, run])));

function timeOf({ run, from = 0 }: Row) {
  const start = runs.value.get(run)?.startedAt;
  return start && timeFormat.format(Date.parse(start) + from * 1000);
}

const shown = computed((): TeamColumn<Row>[] => [
  { key: "time", label: "Time" },
  { key: "run", label: "Run", fill: true, optional: true },
  ...columns.map((column) => ({ align: "right" as const, ...column })),
]);
</script>

<template>
  <UiSection v-if="rows.length" :title>
    <UiTable
      :columns="shown"
      :rows
      :row-key="(row) => rows.indexOf(row)"
      :active="() => false"
      @pick="router.push(momentLink($event))"
    >
      <template #cell-time="{ row }">
        <RouterLink :to="momentLink(row)" class="num hover:underline" @click.stop>{{ timeOf(row) }}</RouterLink>
      </template>
      <template #cell-run="{ row }">
        <span class="font-mono text-xs">{{ runs.get(row.run)?.name }}</span>
      </template>
      <template v-for="{ key, text, moment } in columns" :key #[`cell-${key}`]="{ row }">
        <slot :name="key" :row>
          <RouterLink v-if="moment" :to="momentLink(moment(row))" class="hover:underline" @click.stop>
            {{ text?.(row) }}
          </RouterLink>
          <template v-else>{{ text?.(row) }}</template>
        </slot>
      </template>
    </UiTable>
  </UiSection>
</template>
