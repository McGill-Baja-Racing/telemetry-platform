<script setup lang="ts">
import { Download, Pencil, Plus } from "@lucide/vue";
import { useLocalStorage } from "@vueuse/core";
import { computed, ref, toRaw, watch } from "vue";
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
import { partLabel } from "../components/run/run.ts";
import { useRunViews } from "../components/run/views.ts";
import TeamFold from "../components/shell/TeamFold.vue";
import type { Column } from "../components/ui/types.ts";
import UiButton from "../components/ui/UiButton.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiRadioList from "../components/ui/UiRadioList.vue";
import UiSection from "../components/ui/UiSection.vue";
import UiSegmented from "../components/ui/UiSegmented.vue";
import UiTable from "../components/ui/UiTable.vue";
import { useDecimal } from "../composables/useDecimal.ts";
import { formatValue, localDay, momentFormat } from "../format.ts";
import { signalLabel } from "../signals.ts";

/** `?runs=20,21`, or one run and the part of it shown on its page: `?runs=20&from=512&to=601`. */
const route = useRoute("/export");
const ids = computed(() => listParam(route.query.runs).filter(Boolean));
const { data: recordings } = useRecordings();
const chosen = computed(() =>
  (recordings.value ?? []).filter((run) => ids.value.includes(String(run.id))),
);
const single = computed(() => (ids.value.length === 1 ? chosen.value[0] : undefined));

const { run, laps } = useRun(() => ids.value[0]);
const signals = computed(() => run.data.value?.signals ?? []);

/** The runs of the same test day, to export a whole day from one of its runs. */
const dayRuns = computed(() => {
  const one = single.value;
  if (!one?.gpsTime) return [];
  const day = localDay(one.startedAt);
  return (recordings.value ?? []).filter(
    (other) => !other.archived && other.gpsTime && localDay(other.startedAt) === day,
  );
});
const scope = ref<"run" | "day">("run");
/** Oldest first, as the CSV has them. */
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
/** A few runs by name, more by how many and when, such as "14 runs, Sep 25, 2026, 12:36 – 8:54 PM". */
const runsText = computed(() => {
  const list = runs.value;
  if (list.length <= 3) return names.format(list.map((each) => logTitle(each.name)));
  const [first, last] = [list[0], list[list.length - 1]];
  if (!list.every((each) => each.gpsTime)) return `${list.length} runs`;
  return `${list.length} runs, ${momentFormat.formatRange(Date.parse(first.startedAt), Date.parse(last.endedAt))}`;
});

const { data: formats } = useFormats();
/** The format used last, kept on this computer. */
const formatId = useLocalStorage("export-format", allSignals.id);
const format = computed(() => formats.value?.find((each) => String(each.id) === formatId.value));
/** All signals, when the format used last has been deleted. */
const picked = computed({
  get: () => (format.value ? formatId.value : allSignals.id),
  set: (id: string) => {
    formatId.value = id;
  },
});
const options = computed(() => [
  { value: allSignals.id, label: allSignals.name, detail: allSignals.detail, aside: "Built in" },
  ...(formats.value ?? []).map((each) => ({
    value: String(each.id),
    label: each.name,
    detail: `${each.columns.length} columns, ${rowsText(each.rows)}`,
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

/** The most rows a sheet of Excel holds under its heading. */
const EXCEL_ROWS = 1_048_575;
/** About how many rows the file has, when they can be known before reading it. */
const rowCount = computed(() => {
  const rows = format.value?.rows;
  if (rows && !("hz" in rows)) return 0;
  const { from, to } = span.value;
  return runs.value.reduce((sum, run) => {
    const whole = (Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 1000;
    const seconds = from === undefined ? whole : Number(to) - Number(from);
    return sum + (rows ? seconds * rows.hz : run.sampleCount * (seconds / whole || 1));
  }, 0);
});

/** The CSV's heading and first rows, as cells keyed by their column's position. */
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
  preview.data.value?.lines.slice(1).map((row, line) => ({ ...row, line })),
);
/** A format with a row per sample of a signal has none where that signal has no samples. */
const noRows = computed(() => {
  const rows = format.value?.rows;
  return rows && "signal" in rows
    ? `No ${signalLabel(rows.signal)} samples, so no rows`
    : "No samples, so no rows";
});

const draft = ref<Draft | null>(null);
watch(formatId, () => {
  draft.value = null;
});

/** A new format starts from the signals the run page shows, for your team. */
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

function done(id?: number) {
  formatId.value = id === undefined ? allSignals.id : String(id);
  draft.value = null;
}

const parents = computed(() => {
  const one = single.value;
  const list = { label: "Runs", to: "/runs" };
  if (!one) return [list];
  const { from, to } = route.query;
  return [list, { label: logTitle(one.name), to: { path: `/runs/${one.id}`, query: { from, to } } }];
});
</script>

<template>
  <UiPage title="Export" :parents>
    <template v-if="href" #actions>
      <UiButton variant="primary" :href><Download />Export</UiButton>
    </template>

    <p v-if="ids.length === 0" class="text-faint">Pick the runs to export on the Runs page</p>
    <p v-else-if="!recordings" class="text-faint">Loading the runs…</p>
    <div v-else class="flex flex-col gap-10 @4xl:flex-row @4xl:items-start">
      <div class="grid gap-10 @4xl:w-80 @4xl:flex-none">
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
          <p v-if="runs.length > 1" class="text-muted">{{ runsText }}</p>
        </UiSection>
        <UiSection title="Format">
          <template #actions>
            <UiButton variant="quiet" :disabled="!run.data.value" @click="startNew"><Plus />New format</UiButton>
          </template>
          <TeamFold
            v-slot="{ shown }"
            :items="options"
            :team-of="(option) => option.aside"
            :keep="(option) => option.value === allSignals.id || option.value === picked"
          >
            <UiRadioList v-model="picked" label="Format" :options="shown" />
          </TeamFold>
          <div class="flex items-center justify-between gap-3">
            <span class="text-muted">Decimals</span>
            <UiSegmented v-model="decimal" label="Decimals" :options="decimals" />
          </div>
        </UiSection>
      </div>

      <!-- The file as it downloads, or the format being written, with room for its columns. -->
      <section class="@container min-w-0 flex-1 rounded-xl bg-raised">
        <header class="flex min-h-13 items-center justify-between gap-3 border-b border-line py-2 pr-3 pl-5">
          <h2 v-if="draft">{{ draft.id === undefined ? "New format" : "Edit format" }}</h2>
          <h2 v-else class="truncate font-mono text-sm font-medium" :title="preview.data.value?.file">
            {{ preview.data.value?.file }}
          </h2>
          <UiButton v-if="format && !draft" variant="quiet" size="sm" @click="edit(format)">
            <Pencil />Edit format
          </UiButton>
        </header>
        <ExportFormatEditor v-if="draft" v-model="draft" :signals class="p-5" @done="done" @cancel="draft = null" />
        <div v-else class="px-5 pb-2">
          <p v-if="preview.error.value" class="py-4 text-crit">{{ preview.error.value.message }}</p>
          <p v-else-if="!previewRows" class="py-4 text-faint">Reading the first rows…</p>
          <div v-else :class="{ 'opacity-50': preview.isPlaceholderData.value }">
            <p v-if="rowCount > EXCEL_ROWS" class="py-4 text-crit">
              About {{ formatValue(rowCount / 1e6, 1) }} million rows: Excel stops at about 1 million. Pick a
              format with fewer rows a second
            </p>
            <UiTable class="font-mono text-xs" :columns="previewColumns" :rows="previewRows" :row-key="(row) => row.line" />
            <p v-if="previewRows.length === 0" class="border-t border-line py-4 text-faint">{{ noRows }}</p>
          </div>
        </div>
      </section>
    </div>
  </UiPage>
</template>
