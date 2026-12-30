<script setup lang="ts">
import { Download } from "@lucide/vue";
import { useLocalStorage } from "@vueuse/core";
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import {
  columnLabel,
  csvPath,
  times,
  useCsvPreview,
  useReadings,
} from "../components/export/formats.ts";
import { partKey, partsOf, rowsAt, runsText } from "../components/export/parts.ts";
import SheetColumns from "../components/export/SheetColumns.vue";
import SheetTable from "../components/export/SheetTable.vue";
import { hasData, useSheet } from "../components/export/sheet.ts";
import { logTitle } from "../components/live/logName.ts";
import {
  listParam,
  rangeParam,
  rangeQuery,
  useRecordings,
  useRun,
} from "../components/run/queries.ts";
import UiButton from "../components/ui/UiButton.vue";
import UiDialog from "../components/ui/UiDialog.vue";
import UiFacts from "../components/ui/UiFacts.vue";
import UiLoading from "../components/ui/UiLoading.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiPickerButton from "../components/ui/UiPickerButton.vue";
import UiSegmented from "../components/ui/UiSegmented.vue";
import UiSelect from "../components/ui/UiSelect.vue";
import { useDecimal } from "../composables/useDecimal.ts";
import { formatValue } from "../format.ts";
import { isReadable } from "../signals.ts";

const route = useRoute("/export");
const ids = computed(() => listParam(route.query.runs).filter(Boolean));
const { data: recordings, error, refetch } = useRecordings();
const chosen = computed(() =>
  (recordings.value ?? []).filter((run) => ids.value.includes(String(run.id))),
);
const single = computed(() => (ids.value.length === 1 ? chosen.value[0] : undefined));
const { run, laps } = useRun(() => ids.value[0]);
const signals = computed(() => (run.data.value?.signals ?? []).filter(isReadable));

const shown = computed(() => rangeParam(route.query.from, route.query.to));
const parts = computed(() =>
  single.value ? partsOf(single.value, recordings.value ?? [], laps.value, shown.value) : [],
);
const pickedPart = ref(partKey(shown.value));
const part = computed(
  () =>
    parts.value.find(({ value }) => value === pickedPart.value) ??
    parts.value[0] ?? { runs: chosen.value, range: null },
);

const { sheet, picked, options, edit } = useSheet(() => run.data.value?.signals);
const RAW = "raw";
const rowOptions = computed(() => {
  if (!sheet.value) return [];
  if (sheet.value.raw) return [{ label: "Every reading", value: RAW }];
  const { columns, rows } = sheet.value;
  const names = "per" in rows ? [] : columns.map(({ signal }) => signal);
  if ("signal" in rows) names.push(rows.signal);
  const readings = new Set(names.filter((name) => !times[name]));
  return [
    ...[1, 10, 20, 50, 100, 200].map((hz) => ({
      label: `${hz} a second`,
      value: String(hz),
      aside: formatValue(rowsAt(hz, part.value), 0),
    })),
    { label: "Each lap", value: "lap" },
    { label: "Each sector", value: "sector" },
    ...[...readings].map((name) => ({
      label: `Each ${columnLabel(name)} reading`,
      value: name,
    })),
  ];
});
const pickedRows = computed({
  get: () => {
    if (!sheet.value || sheet.value.raw) return RAW;
    return String(Object.values(sheet.value.rows)[0]);
  },
  set: (value) => {
    if (!sheet.value || value === RAW) return;
    const { columns, rows } = sheet.value;
    if (value === "lap" || value === "sector") {
      picked.value = value;
      // From laps to sectors, the figures ticked stay.
      if ("per" in rows && columns !== sheet.value.columns) edit({ columns });
      return;
    }
    if ("per" in rows) picked.value = "charts";
    edit({ rows: /^\d+$/.test(value) ? { hz: Number(value) } : { signal: value } });
  },
});

const decimal = useDecimal();
const decimals = [
  { label: "1.5", value: "." as const },
  { label: "1,5", value: "," as const },
];
const lapTimes = useLocalStorage<"seconds" | "clock">("export-times", "seconds");
const lapTimeOptions = computed(() => [
  { label: `71${decimal.value}8`, value: "seconds" as const },
  { label: `1:11${decimal.value}8`, value: "clock" as const },
]);

const asked = computed(() => ({
  runs: part.value.runs.map(({ id }) => id).join(","),
  ...rangeQuery(part.value.range),
}));
const href = computed(() => {
  if (!asked.value.runs || !sheet.value) return undefined;
  const { raw, name, columns, rows } = sheet.value;
  if (!raw && !hasData(sheet.value)) return undefined;
  const format = raw ? "all" : JSON.stringify({ name, columns, rows });
  return csvPath({ ...asked.value, format, times: lapTimes.value });
});
const preview = useCsvPreview(href, decimal);

const counted = computed(() => {
  if (!href.value || !sheet.value) return undefined;
  if (sheet.value.raw) return asked.value;
  const { rows } = sheet.value;
  return "hz" in rows ? undefined : { ...asked.value, ...rows };
});
const readings = useReadings(counted);
const rowCount = computed(() => {
  const rows = sheet.value?.rows;
  if (!href.value || !rows) return undefined;
  if (counted.value) return readings.data.value?.count;
  return "hz" in rows ? rowsAt(rows.hz, part.value) : undefined;
});

const EXCEL_ROWS = 1_048_575;
const facts = computed(() => {
  const count = rowCount.value;
  const tooLong = count !== undefined && count > EXCEL_ROWS;
  const rows = formatValue(count, 0);
  const limit = `, Excel opens only the first ${formatValue(EXCEL_ROWS, 0)}`;
  return [
    ...(chosen.value.length > 1 ? [{ label: "Runs", value: runsText(chosen.value) }] : []),
    { label: "Rows", value: tooLong ? rows + limit : rows, crit: tooLong },
    { label: "File", value: (href.value && preview.data.value?.file) ?? "–" },
  ];
});

const lines = computed(() => preview.data.value?.lines ?? []);
const more = computed(() => (rowCount.value ?? 0) - (lines.value.length - 1));
const noRows = computed(() => {
  const rows = sheet.value?.rows ?? {};
  if ("per" in rows) return `No laps${rows.per === "sector" ? " with sectors" : ""}, so no rows`;
  const what = "signal" in rows ? `${columnLabel(rows.signal)} readings` : "readings";
  return `No ${what}, so no rows`;
});

const choosing = ref(false);

/** Undefined when there is something to export, and while the runs load. */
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
  <UiPage title="Export" :back fill>
    <template v-if="!emptyText" #actions>
      <UiButton variant="primary" :href :disabled="!href"><Download />Download CSV</UiButton>
    </template>
    <template v-if="!emptyText" #details><UiFacts :items="facts" /></template>

    <div v-if="emptyText" class="grid justify-items-start gap-3">
      <p class="text-faint">{{ emptyText }}</p>
      <UiButton to="/runs">Pick runs</UiButton>
    </div>
    <UiLoading v-else-if="!recordings" what="the runs" :error @retry="refetch()" />
    <UiLoading v-else-if="!sheet" what="the signals" :error="run.error.value" @retry="run.refetch()" />
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <UiSelect
          v-if="single"
          v-model="pickedPart"
          label="Data"
          search-by="Find a lap"
          class="flex-1 lg:w-52 lg:flex-none"
          :options="parts"
        />
        <UiSelect v-model="pickedRows" label="Rows" class="flex-1 lg:w-60 lg:flex-none" :options="rowOptions" />
        <div class="flex w-full items-center justify-end gap-2.5 lg:w-auto lg:flex-1">
          <UiPickerButton label="Columns" class="flex-1 lg:hidden" @click="choosing = true">
            <span class="flex-1 truncate text-left">{{ options.find(({ value }) => value === picked)?.label }}</span>
          </UiPickerButton>
          <template v-if="'per' in sheet.rows">
            <span class="text-muted max-sm:sr-only lg:max-xl:sr-only">Times</span>
            <UiSegmented v-model="lapTimes" label="Times" :options="lapTimeOptions" />
          </template>
          <span class="text-muted max-sm:sr-only lg:max-xl:sr-only">Decimal mark</span>
          <UiSegmented v-model="decimal" label="Decimal mark" :options="decimals" />
        </div>
      </div>

      <div class="-mx-4.5 -mb-8 flex border-t border-line sm:-mx-10 sm:-mb-6 lg:min-h-96 lg:grow lg:basis-0 2xl:border-x">
        <div class="min-w-0 flex-1 overflow-auto">
          <p v-if="!href" class="px-4.5 py-4 text-faint sm:px-10">
            {{ signals.length ? "Tick a signal" : "This run has no signal" }}
          </p>
          <p v-else-if="preview.error.value" class="px-4.5 py-4 text-crit sm:px-10">{{ preview.error.value.message }}</p>
          <p v-else-if="lines.length === 0" class="px-4.5 py-4 text-faint sm:px-10">Reading the first rows…</p>
          <div
            v-else
            class="transition-opacity"
            :class="{ 'pointer-events-none opacity-50 delay-200': preview.isPlaceholderData.value }"
          >
            <SheetTable
              :lines
              :columns="sheet.columns"
              :fixed="sheet.raw"
              @update:columns="edit({ columns: $event })"
            />
            <p v-if="lines.length === 1" class="sticky left-0 w-fit px-4.5 py-4 text-faint sm:px-10">{{ noRows }}</p>
            <p v-else-if="more > 0" class="num sticky left-0 w-fit px-4.5 py-4 text-faint sm:px-10">
              {{ formatValue(more, 0) }} more rows
            </p>
          </div>
        </div>
        <SheetColumns
          v-model:picked="picked"
          class="w-80 border-l border-line py-3.5 pr-10 pl-4 max-lg:hidden"
          :sheet
          :options
          :signals
          @columns="edit({ columns: $event })"
        />
      </div>
      <UiDialog v-model:open="choosing" title="Columns">
        <SheetColumns v-model:picked="picked" :sheet :options :signals @columns="edit({ columns: $event })" />
      </UiDialog>
    </template>
  </UiPage>
</template>
