<script setup lang="ts">
import { Download, GitCompare, Search, Upload, X } from "@lucide/vue";
import { useLocalStorage, useMediaQuery } from "@vueuse/core";
import { computed, ref, useTemplateRef } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { errorText } from "../../api.ts";
import { useLogImport } from "../../components/run/logImport.ts";
import { useRecordings } from "../../components/run/queries.ts";
import RunImportStatus from "../../components/run/RunImportStatus.vue";
import RunPreview from "../../components/run/RunPreview.vue";
import { durationOf, formatStarted } from "../../components/run/run.ts";
import type { Column, DayRange, Sort } from "../../components/ui/types.ts";
import UiButton from "../../components/ui/UiButton.vue";
import UiCheckbox from "../../components/ui/UiCheckbox.vue";
import UiDateRange from "../../components/ui/UiDateRange.vue";
import UiIconButton from "../../components/ui/UiIconButton.vue";
import UiIssue from "../../components/ui/UiIssue.vue";
import UiPage from "../../components/ui/UiPage.vue";
import UiTable from "../../components/ui/UiTable.vue";
import UiTextField from "../../components/ui/UiTextField.vue";
import UiValue from "../../components/ui/UiValue.vue";
import { formatClock, formatDays, formatValue, isDay, localDay, testDay } from "../../format.ts";

const { data: recordings, error, refetch } = useRecordings();

const route = useRoute("/runs/");
const router = useRouter();

/**
 * The search and the days shown are kept in the address: coming back from a run finds the list as
 * it was, and a link shows the same runs.
 */
const search = computed({
  get: () => String(route.query.q ?? ""),
  set: (q) => router.replace({ query: { ...route.query, q: q || undefined } }),
});
const days = computed({
  get: (): DayRange | null => {
    const { from, to } = route.query;
    return isDay(from) && isDay(to) && from <= to ? [from, to] : null;
  },
  set: (range: DayRange | null) =>
    router.replace({ query: { ...route.query, from: range?.[0], to: range?.[1] } }),
});
const sort = ref<Sort>({ key: "started", descending: true });

/** In km/h: GPS gives a parked car a speed too, and the slowest real run, a pull, reaches 6. */
const PARKED_SPEED = 5;
/** Newest first, as the API lists them. Without GPS time, a run counts from 1970 and has no day. */
const all = computed(() =>
  (recordings.value ?? []).map((run) => ({
    ...run,
    started: Date.parse(run.startedAt),
    duration: durationOf(run),
    /** km/h, or 0 for a car that stayed parked or had no GPS. */
    topSpeed: run.topSpeed && run.topSpeed >= PARKED_SPEED ? run.topSpeed : 0,
    day: run.gpsTime ? localDay(run.startedAt) : undefined,
  })),
);
type Run = (typeof all.value)[number];
/** Whether the logger named the run, by number or by date, and nobody since. */
const unnamed = (run: Run) => /^log_[\d_-]+\.bin$/.test(run.name);
/** The days with runs, oldest first. */
const runDays = computed(() => [...new Set(all.value.flatMap((run) => run.day ?? []))].sort());

const runs = computed(() => {
  const text = search.value.trim().toLowerCase();
  const range = days.value;
  const inRange = (day?: string) => day !== undefined && range !== null && range[0] <= day && day <= range[1];
  return all.value.filter((run) => run.name.toLowerCase().includes(text) && (!range || inRange(run.day)));
});

/** By date, runs are grouped by test day; those without GPS time go last. */
const byDay = computed(() => sort.value.key === "started");
const dayName = (run: Run) => (run.day ? testDay(run.startedAt) : "No GPS time");
const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

/** The days closed in the list, kept on this computer. */
const collapsed = useLocalStorage<string[]>("runs-collapsed-days", []);
const dayNames = computed(() => [...new Set(runs.value.map(dayName))]);
const allCollapsed = computed(() => dayNames.value.every((name) => collapsed.value.includes(name)));

const columns: Column[] = [
  { key: "select", label: "", optional: true },
  { key: "name", label: "Run", sortable: true, fill: true },
  { key: "topSpeed", label: "Top speed", align: "right", sortable: true },
  { key: "started", label: "Started", align: "right", optional: true, sortable: true },
  { key: "duration", label: "Duration", align: "right", sortable: true },
];

/** Below 80rem the preview would leave the run names a few letters: a row opens its run. */
const hasPreview = useMediaQuery("(min-width: 80rem)");
const picked = ref<number>();
/** The preview follows the list: it never shows a run of a closed day. */
const listed = computed(() =>
  byDay.value ? runs.value.filter((run) => !collapsed.value.includes(dayName(run))) : runs.value,
);
const previewed = computed(() => listed.value.find((run) => run.id === picked.value) ?? listed.value[0]);

function pick(run: Run) {
  if (hasPreview.value) picked.value = run.id;
  else router.push(`/runs/${run.id}`);
}

/** Up and down move from run to run, past closed days, and the preview follows. */
function step(event: KeyboardEvent) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const from = event.target as HTMLElement;
  if (!by || !from.matches("[data-run]")) return;
  event.preventDefault();
  const links = [...document.querySelectorAll<HTMLElement>("tr:not([inert]) [data-run]")];
  links[links.indexOf(from) + by]?.focus();
}

/** Runs to export together, or two to compare. */
const selected = ref<number[]>([]);
function select(id: number, on: boolean) {
  selected.value = on ? [...selected.value, id] : selected.value.filter((other) => other !== id);
}
const compareLink = computed(() =>
  selected.value.length === 2 ? `/compare?runs=${selected.value.join(",")}` : undefined,
);

const picker = useTemplateRef("picker");
const logImport = useLogImport((id) => {
  picked.value = id;
});
const importing = computed(() => ["uploading", "importing"].includes(logImport.state.value?.step ?? ""));

function importFiles(input: HTMLInputElement) {
  logImport.start([...(input.files ?? [])]);
  // Picking the same file again must still start an import.
  input.value = "";
}
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPage title="Runs" class="flex-1">
      <template #actions>
        <UiButton :disabled="importing" @click="picker?.click()"><Upload />Import a log file</UiButton>
        <input
          ref="picker"
          type="file"
          accept=".bin,.utc"
          multiple
          hidden
          @change="importFiles($event.target as HTMLInputElement)"
        />
      </template>
      <template v-if="logImport.state.value" #details>
        <RunImportStatus :state="logImport.state.value" @cancel="logImport.cancel" @dismiss="logImport.dismiss" />
      </template>

      <div class="flex flex-wrap items-center gap-2.5">
        <UiTextField v-model="search" type="search" label="Search runs" placeholder="Name or file" class="w-full sm:w-65">
          <Search />
        </UiTextField>
        <UiDateRange v-model="days" label="Date" :marked="runDays" />
        <UiButton
          v-if="byDay && dayNames.length > 1"
          variant="quiet"
          size="sm"
          class="ml-auto"
          @click="collapsed = allCollapsed ? [] : dayNames"
        >
          {{ allCollapsed ? "Expand all" : "Collapse all" }}
        </UiButton>
      </div>

      <UiIssue v-if="error" tone="crit" title="The runs could not be loaded" :effect="errorText(error)">
        <UiButton size="sm" @click="refetch()">Try again</UiButton>
      </UiIssue>
      <p v-else-if="!recordings" class="text-faint">Loading the runs…</p>
      <p v-else-if="recordings.length === 0" class="text-faint">No runs yet</p>
      <p v-else-if="runs.length === 0" class="text-faint">
        {{ search ? `No run matches “${search}”` : "No runs" }}{{ days ? ` on ${formatDays(days)}` : "" }}.
        <button type="button" class="cursor-pointer text-fg hover:underline" @click="router.replace({ query: {} })">
          {{ days ? "Clear the filters" : "Clear the search" }}
        </button>
      </p>

      <div v-else class="flex items-start gap-10">
        <UiTable
          v-model:sort="sort"
          v-model:collapsed="collapsed"
          class="min-w-0 flex-1"
          :columns
          :rows="runs"
          :row-key="(row) => row.id"
          :group="byDay ? dayName : undefined"
          :active="(row) => hasPreview && row.id === previewed?.id"
          @pick="pick"
          @keydown="step"
        >
          <template #cell-select="{ row }">
            <UiCheckbox
              :model-value="selected.includes(row.id)"
              :label="`Select ${row.name}`"
              @update:model-value="select(row.id, $event)"
              @click.stop
            />
          </template>
          <template #cell-name="{ row }">
            <RouterLink :to="`/runs/${row.id}`" data-run class="inline-block max-w-full truncate align-bottom font-mono text-xs hover:underline" :class="{ 'text-muted': unnamed(row) }" @focus="picked = row.id">
              {{ row.name }}
            </RouterLink>
          </template>
          <template #cell-topSpeed="{ row }">
            <UiValue v-if="row.topSpeed" :value="formatValue(row.topSpeed, 0)" unit="km/h" />
            <span v-else class="text-faint">–</span>
          </template>
          <template #cell-started="{ row }">
            {{ byDay ? (row.gpsTime ? time.format(row.started) : "") : formatStarted(row) }}
          </template>
          <template #cell-duration="{ row }">{{ formatClock(row.duration, false) }}</template>
        </UiTable>
        <!-- Its place is kept with every day closed, so that the table keeps its width. -->
        <div v-if="hasPreview" class="sticky top-4 w-75 flex-none">
          <RunPreview v-if="previewed" :run="previewed" />
        </div>
      </div>
    </UiPage>

    <div v-if="selected.length" class="pointer-events-none sticky bottom-4 mb-4 flex justify-center px-4">
      <div class="pointer-events-auto flex animate-pop-in items-center gap-2 rounded-2xl bg-popover py-1.5 pr-1.5 pl-4 shadow-popover">
        <b class="mr-1.5 font-semibold whitespace-nowrap">
          {{ selected.length === 1 ? "1 run selected" : `${selected.length} runs selected` }}
        </b>
        <UiButton
          variant="primary"
          :to="compareLink"
          :disabled="!compareLink"
          :title="compareLink ? undefined : 'Compare takes two runs'"
        >
          <GitCompare />Compare
        </UiButton>
        <UiButton :to="{ path: '/export', query: { runs: selected.join(',') } }"><Download />Export</UiButton>
        <UiIconButton label="Clear selection" @click="selected = []"><X /></UiIconButton>
      </div>
    </div>
  </div>
</template>
