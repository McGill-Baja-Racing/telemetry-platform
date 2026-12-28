<script setup lang="ts">
import { Download, Pencil, Plus } from "@lucide/vue";
import { useLocalStorage } from "@vueuse/core";
import { computed, nextTick, ref, toRaw, useTemplateRef } from "vue";
import { useRoute } from "vue-router";
import ExportFormatEditor from "../components/export/ExportFormatEditor.vue";
import {
  allSignals,
  csvPath,
  type Draft,
  type Format,
  newColumn,
  rowsText,
  useCsvPreview,
  useFormats,
} from "../components/export/formats.ts";
import { logTitle } from "../components/live/logName.ts";
import {
  listParam,
  rangeParam,
  rangeQuery,
  useRecordings,
  useRun,
} from "../components/run/queries.ts";
import { durationOf, partLabel } from "../components/run/run.ts";
import { useRunViews } from "../components/run/views.ts";
import TeamFold from "../components/shell/TeamFold.vue";
import type { Column } from "../components/ui/types.ts";
import UiButton from "../components/ui/UiButton.vue";
import UiLoading from "../components/ui/UiLoading.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiRadioList from "../components/ui/UiRadioList.vue";
import UiSection from "../components/ui/UiSection.vue";
import UiSegmented from "../components/ui/UiSegmented.vue";
import UiSetting from "../components/ui/UiSetting.vue";
import UiTable from "../components/ui/UiTable.vue";
import { useDecimal } from "../composables/useDecimal.ts";
import { countOf, formatValue, localDay, momentFormat } from "../format.ts";
import { signalLabel } from "../signals.ts";

/** `?runs=20,21`, or `?runs=20&from=512&to=601` in seconds. */
const route = useRoute("/export");
const ids = computed(() => listParam(route.query.runs).filter(Boolean));
const { data: recordings, error, refetch } = useRecordings();
const chosen = computed(() =>
  (recordings.value ?? []).filter((run) => ids.value.includes(String(run.id))),
);
const single = computed(() => (ids.value.length === 1 ? chosen.value[0] : undefined));

const { run, laps } = useRun(() => ids.value[0]);
const signals = computed(() => run.data.value?.signals ?? []);

const dayRuns = computed(() => {
  const one = single.value;
  if (!one?.gpsTime) return [];
  const day = localDay(one.startedAt);
  return (recordings.value ?? []).filter(
    (other) => !other.archived && other.gpsTime && localDay(other.startedAt) === day,
  );
});
const scope = ref<"run" | "day">("run");
const runs = computed(() =>
  (scope.value === "day" ? dayRuns.value : chosen.value).toSorted((a, b) =>
    a.startedAt.localeCompare(b.startedAt),
  ),
);

const shown = computed(() => rangeParam(route.query.from, route.query.to));
const part = ref<"shown" | "whole">("shown");
const partOptions = computed(() => {
  const range = shown.value;
  if (!range) return [];
  return [
    { label: "Whole run", value: "whole" as const },
    { label: partLabel(laps.value, range), value: "shown" as const },
  ];
});
const span = computed(() => {
  const whole = part.value === "whole" || scope.value === "day";
  return rangeQuery(whole ? null : shown.value);
});

const names = new Intl.ListFormat(undefined, { type: "conjunction" });
const runNames = computed(() => runs.value.map((each) => logTitle(each.name)));
const runsText = computed(() => {
  const list = runs.value;
  if (list.length <= 3) return names.format(runNames.value);
  if (!list.every((each) => each.gpsTime))
    return names.format([...runNames.value.slice(0, 2), `${list.length - 2} more`]);
  const [first, last] = [list[0], list[list.length - 1]];
  const dates = momentFormat.formatRange(Date.parse(first.startedAt), Date.parse(last.endedAt));
  return scope.value === "day" ? dates : `${list.length} runs, ${dates}`;
});

const { data: formats } = useFormats();
const formatId = useLocalStorage("export-format", allSignals.id);
const format = computed(() => formats.value?.find((each) => String(each.id) === formatId.value));
const picked = computed({
  get: () => (format.value ? formatId.value : allSignals.id),
  set: (id: string) => {
    formatId.value = id;
  },
});
const options = computed(() => [
  { value: allSignals.id, label: allSignals.name, detail: allSignals.detail, aside: "" },
  ...(formats.value ?? []).map((each) => ({
    value: String(each.id),
    label: each.name,
    detail: `${countOf(each.columns.length, "column")}, ${rowsText(each.rows)}`,
    aside: each.team,
  })),
]);

const decimal = useDecimal();
const decimals = [
  { label: "1.5", value: "." as const },
  { label: "1,5", value: "," as const },
];
const href = computed(() => {
  const list = runs.value.map((each) => each.id).join(",");
  return list ? csvPath({ runs: list, format: picked.value, ...span.value }) : undefined;
});

const EXCEL_ROWS = 1_048_575;
const rowCount = computed(() => {
  const rows = format.value?.rows;
  if (rows && !("hz" in rows)) return 0;
  const { from, to } = span.value;
  return runs.value.reduce((sum, run) => {
    const whole = durationOf(run);
    const seconds = from === undefined ? whole : Number(to) - Number(from);
    return sum + (rows ? seconds * rows.hz : run.sampleCount * (seconds / whole || 1));
  }, 0);
});

const preview = useCsvPreview(href, decimal);
const previewColumns = computed(() => {
  const [heading = [], ...rows] = preview.data.value?.lines ?? [];
  return heading.map((label, index): Column => {
    const cells = rows.map((row) => row[index]).filter(Boolean);
    const numbers =
      cells.length > 0 && cells.every((cell) => Number.isFinite(Number(cell?.replace(",", "."))));
    return { key: String(index), label, align: numbers ? "right" : "left" };
  });
});
const previewRows = computed(() =>
  preview.data.value?.lines
    .slice(1)
    .map((cells, line): { [column: number]: string; line: number } => ({ ...cells, line })),
);
const noRows = computed(() => {
  const rows = format.value?.rows;
  return rows && "signal" in rows
    ? `No ${signalLabel(rows.signal)} readings, so no rows`
    : "No readings, so no rows";
});

const draft = ref<Draft | null>(null);
const newButton = useTemplateRef("newButton");
const editButton = useTemplateRef("editButton");

const { view, team } = useRunViews();
function startNew() {
  const shownSignals = signals.value.filter((signal) => view.value.signals.includes(signal.name));
  draft.value = {
    name: "",
    team: team.value,
    columns: [newColumn("time"), ...shownSignals.map((signal) => newColumn(signal.name, signal.units))],
    rows: { hz: 100 },
  };
}

function edit(saved: Format) {
  draft.value = structuredClone(toRaw(saved));
}

async function close() {
  const opener = draft.value?.id === undefined ? newButton : editButton;
  draft.value = null;
  await nextTick();
  opener.value?.$el.focus();
}

function done(id?: number) {
  formatId.value = id === undefined ? allSignals.id : String(id);
  close();
}

/** Why there is nothing to export: undefined when there is, and while the runs load. */
const emptyText = computed(() => {
  if (ids.value.length === 0) return "No run picked";
  if (!recordings.value || chosen.value.length) return undefined;
  return ids.value.length === 1 ? "This run is not in the list" : "These runs are not in the list";
});

const back = computed(() => {
  const one = single.value;
  if (!one) return { label: "Runs", to: "/runs" };
  const { from, to } = route.query;
  return { label: logTitle(one.name), to: { path: `/runs/${one.id}`, query: { from, to } } };
});
</script>

<template>
  <UiPage title="Export" :back>
    <template v-if="href" #actions>
      <UiButton variant="primary" :href :class="{ invisible: draft }"><Download />Download CSV</UiButton>
    </template>

    <div v-if="emptyText" class="grid justify-items-start gap-3">
      <p class="text-faint">{{ emptyText }}</p>
      <UiButton to="/runs">Pick runs</UiButton>
    </div>
    <UiLoading v-else-if="!recordings" what="the runs" :error @retry="refetch()" />
    <div v-else class="flex flex-col gap-10 @5xl:flex-row @5xl:items-start @5xl:gap-8">
      <div class="grid gap-10 @2xl:grid-cols-2 @2xl:items-baseline @5xl:w-72 @5xl:flex-none @5xl:grid-cols-1">
        <UiSection v-if="dayRuns.length > 1 || partOptions.length || runs.length > 1" title="Data">
          <div class="flex flex-wrap gap-2.5 empty:hidden">
            <UiSegmented
              v-if="dayRuns.length > 1"
              v-model="scope"
              label="Runs"
              :options="[
                { label: 'This run', value: 'run' },
                { label: `Its test day, ${dayRuns.length} runs`, value: 'day' },
              ]"
            />
            <UiSegmented v-if="partOptions.length && scope === 'run'" v-model="part" label="Part of the run" :options="partOptions" />
          </div>
          <p v-if="runs.length > 1" class="text-pretty text-muted" :title="names.format(runNames)">{{ runsText }}</p>
        </UiSection>
        <UiSection title="Format">
          <template #actions>
            <UiButton ref="newButton" variant="quiet" size="sm" :disabled="!run.data.value || draft !== null" @click="startNew">
              <Plus />New format
            </UiButton>
          </template>
          <!-- Picking another format would throw away the one being written. -->
          <div class="grid grid-cols-1 gap-3.5 transition" :inert="draft !== null" :class="{ 'opacity-50': draft }">
            <TeamFold
              v-slot="{ shown }"
              class="-ml-2.5"
              :items="options"
              :team-of="(option) => option.aside"
              :keep="(option) => option.value === allSignals.id || option.value === picked"
            >
              <UiRadioList v-model="picked" label="Format" :options="shown" />
            </TeamFold>
          </div>
          <UiSetting v-model="decimal" label="Decimal mark" :options="decimals" />
        </UiSection>
      </div>

      <section class="@container min-w-0 flex-1 rounded-xl bg-raised">
        <header class="flex min-h-13 items-center justify-between gap-3 border-b border-line py-2 pr-3 pl-5">
          <h2 v-if="draft">{{ draft.id === undefined ? "New format" : "Edit format" }}</h2>
          <h2 v-else class="truncate font-mono text-sm font-medium" :title="preview.data.value?.file">
            {{ preview.data.value?.file }}
          </h2>
          <UiButton v-if="format && !draft" ref="editButton" variant="quiet" size="sm" @click="edit(format)">
            <Pencil />Edit format
          </UiButton>
        </header>
        <ExportFormatEditor v-if="draft" v-model="draft" :signals class="p-5" @done="done" @cancel="close" />
        <div v-else class="px-5 pb-2">
          <p v-if="preview.error.value" class="py-4 text-crit">{{ preview.error.value.message }}</p>
          <p v-else-if="!previewRows" class="py-4 text-faint">Reading the first rows…</p>
          <div v-else :class="{ 'opacity-50': preview.isPlaceholderData.value }">
            <p v-if="rowCount > EXCEL_ROWS" class="py-4 text-crit">
              About {{ formatValue(rowCount / 1e6, 1) }} million rows: Excel opens only the first million.
              {{ runs.length > 1 ? "Export fewer runs, or make" : "Make" }} a format with fewer rows a second
            </p>
            <UiTable class="font-mono text-xs" :columns="previewColumns" :rows="previewRows" :row-key="(row) => row.line">
              <!-- With several runs the first column is the file name, cut to leave the values room. -->
              <template v-if="runs.length > 1" #cell-0="{ row }">
                <span class="block max-w-18 truncate" :title="row[0]">{{ row[0] }}</span>
              </template>
            </UiTable>
            <p v-if="previewRows.length === 0" class="border-t border-line py-4 text-faint">{{ noRows }}</p>
          </div>
        </div>
      </section>
    </div>
  </UiPage>
</template>
