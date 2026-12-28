<script setup lang="ts" generic="Row extends { run: number } & Partial<Moment>">
import { Check, ChevronRight, Copy } from "@lucide/vue";
import { refAutoReset } from "@vueuse/core";
import { computed } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { useDecimal } from "../../composables/useDecimal.ts";
import { formatValue, localDay, timeFormat } from "../../format.ts";
import { logTitle } from "../live/logName.ts";
import { momentLink } from "../run/queries.ts";
import { nameStyle } from "../run/run.ts";
import UiButton from "../ui/UiButton.vue";
import UiSection from "../ui/UiSection.vue";
import UiTable from "../ui/UiTable.vue";
import { copyFormats, tableCopy } from "./copyTable.ts";
import type { Moment, TeamColumn, TeamDay } from "./teamDay.ts";

/**
 * A table of a team's page, a row per run or moment, which opens it. A slot named after a column
 * draws its cells, and the table copies into a spreadsheet.
 */
const { title, day, columns, rows, crowded } = defineProps<{
  title: string;
  day: TeamDay;
  columns: TeamColumn<Row>[];
  rows: Row[];
  /** Many columns: the run's name shows only where there is room. */
  crowded?: boolean;
}>();
defineSlots<Record<string, (props: { row: Row }) => unknown>>();

const router = useRouter();
const runs = computed(() => new Map(day.runs.map((run) => [run.id, run])));

function at(write: (ms: number) => string) {
  return ({ run, from = 0 }: Row) => {
    const start = runs.value.get(run)?.startedAt;
    return start && write(Date.parse(start) + from * 1000);
  };
}
const timeOf = at(timeFormat.format);
const fileOf = ({ run }: Row) => runs.value.get(run)?.name ?? "";
const nameOf = (row: Row) => logTitle(fileOf(row));

const when = [
  { label: "Date", value: at(localDay) },
  { label: "Time", value: at((ms) => new Date(ms).toTimeString().slice(0, 8)) },
];

const shown = computed((): TeamColumn<Row>[] => [
  { key: "time", label: "Time", parts: when },
  { key: "run", label: "Run", fill: true, optional: crowded ? "wide" : true, text: nameOf },
  ...columns.map((column) => ({ align: "right" as const, ...column })),
]);

function shownText({ text, value, digits = 0 }: TeamColumn<Row>, row: Row) {
  if (text) return text(row);
  const cell = value?.(row);
  return typeof cell === "string" ? cell : formatValue(cell, digits);
}

const decimal = useDecimal();
const copied = refAutoReset<boolean | null>(null, 2000);
function copy() {
  copied.value = copyFormats(tableCopy(shown.value, rows, decimal.value));
}
</script>

<template>
  <UiSection v-if="rows.length" :title>
    <template #actions>
      <UiButton variant="quiet" size="sm" @click="copy">
        <Check v-if="copied" />
        <Copy v-else />
        {{ copied === null ? "Copy" : copied ? "Copied" : "Not copied" }}
      </UiButton>
    </template>
    <UiTable
      :columns="shown"
      :rows
      :row-key="(row) => rows.indexOf(row)"
      :active="() => false"
      @pick="router.push(momentLink($event))"
    >
      <template #cell-time="{ row }">
        <RouterLink :to="momentLink(row)" class="num inline-flex items-center gap-0.5 hover:underline" @click.stop>
          {{ timeOf(row) }}<ChevronRight class="size-3.5 flex-none text-faint" />
        </RouterLink>
      </template>
      <template #cell-run="{ row }">
        <span :class="nameStyle(fileOf(row))">{{ nameOf(row) }}</span>
      </template>
      <template v-for="column in columns" :key="column.key" #[`cell-${column.key}`]="{ row }">
        <slot :name="column.key" :row>
          <RouterLink
            v-if="column.moment"
            :to="momentLink(column.moment(row))"
            class="hover:underline"
            @click.stop
          >
            {{ shownText(column, row) }}
          </RouterLink>
          <template v-else>{{ shownText(column, row) }}</template>
        </slot>
      </template>
    </UiTable>
  </UiSection>
</template>
