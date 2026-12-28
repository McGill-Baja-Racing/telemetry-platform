<script setup lang="ts">
import { Ellipsis, Search, Upload } from "@lucide/vue";
import { useLocalStorage, useMediaQuery } from "@vueuse/core";
import { computed, ref, useTemplateRef, watch } from "vue";
import { onBeforeRouteLeave, RouterLink, useRoute, useRouter } from "vue-router";
import { logTitle } from "../../components/live/logName.ts";
import { useLogImport } from "../../components/run/logImport.ts";
import { useRecordings } from "../../components/run/queries.ts";
import RunImportStatus from "../../components/run/RunImportStatus.vue";
import RunPreview from "../../components/run/RunPreview.vue";
import RunSelection from "../../components/run/RunSelection.vue";
import {
  durationOf,
  formatStarted,
  isForgettable,
  nameStyle,
  PARKED_SPEED,
  RUN_SEARCH,
  runDay,
  runLabel,
  SHORT_SECONDS,
} from "../../components/run/run.ts";
import AllCarsButton from "../../components/shell/AllCarsButton.vue";
import { groupRows } from "../../components/ui/table.ts";
import type { Column, DayRange, Sort } from "../../components/ui/types.ts";
import UiButton from "../../components/ui/UiButton.vue";
import UiCheckbox from "../../components/ui/UiCheckbox.vue";
import UiDateRange from "../../components/ui/UiDateRange.vue";
import UiIconButton from "../../components/ui/UiIconButton.vue";
import UiLoading from "../../components/ui/UiLoading.vue";
import UiMenu from "../../components/ui/UiMenu.vue";
import UiPage from "../../components/ui/UiPage.vue";
import UiTable from "../../components/ui/UiTable.vue";
import UiTextField from "../../components/ui/UiTextField.vue";
import UiValue from "../../components/ui/UiValue.vue";
import { useCars } from "../../composables/useCars.ts";
import { useQueryParam } from "../../composables/useQueryParam.ts";
import { countOf, formatClock, formatDays, formatValue, isDay, localDay, timeFormat } from "../../format.ts";
import { withItem } from "../../lists.ts";
import { matches } from "../../search.ts";

const { data: recordings, error, refetch } = useRecordings();

const route = useRoute("/runs/");
const router = useRouter();

const search = useQueryParam("q");
const days = computed({
  get: (): DayRange | null => {
    const { from, to } = route.query;
    return isDay(from) && isDay(to) && from <= to ? [from, to] : null;
  },
  set: (range: DayRange | null) =>
    router.replace({ query: { ...route.query, from: range?.[0], to: range?.[1] } }),
});

const list = computed(() => {
  const { show } = route.query;
  return show === "short" || show === "archived" ? show : "current";
});
/** Without the sort, since each list has its own default. */
const listLink = (show?: "short" | "archived") => ({
  path: "/runs",
  query: { ...route.query, show, sort: undefined },
});

const columns = computed((): Column[] => [
  { key: "select", label: "", optional: list.value === "current" },
  { key: "name", label: "Run", sortable: true, fill: true },
  { key: "topSpeed", label: "Top speed", align: "right", sortable: true },
  { key: "started", label: "Started", align: "right", optional: true, sortable: true },
  { key: "duration", label: "Duration", align: "right", sortable: true },
]);

const sortParam = useQueryParam("sort");
const sort = computed({
  get: (): Sort => {
    const [key, order] = sortParam.value.split("-");
    const sortable = columns.value.some((column) => column.sortable && column.key === key);
    if (sortable && (order === "asc" || order === "desc")) return { key, descending: order === "desc" };
    return { key: list.value === "short" ? "duration" : "started", descending: true };
  },
  set: ({ key, descending }) => {
    sortParam.value = `${key}-${descending ? "desc" : "asc"}`;
  },
});

const { shown: car, isNarrowed, isOfCar } = useCars();

/** The logger's number, which orders the runs without GPS time; named and dated ones come first. */
function logNumber(name: string) {
  return Number(/^log_(\d+)\.bin$/.exec(name)?.[1] ?? 1e6);
}

const all = computed(() =>
  (recordings.value ?? []).filter(isOfCar).map((run) => ({
    ...run,
    started: run.gpsTime ? Date.parse(run.startedAt) : logNumber(run.name),
    duration: durationOf(run),
    topSpeed: run.topSpeed && run.topSpeed >= PARKED_SPEED ? run.topSpeed : 0,
    day: run.gpsTime ? localDay(run.startedAt) : undefined,
  })),
);
type Run = (typeof all.value)[number];
const lists = {
  current: { title: "Runs", has: (run: Run) => !run.archived },
  short: {
    title: `Runs under ${SHORT_SECONDS} s`,
    has: (run: Run) => !run.archived && run.duration < SHORT_SECONDS,
  },
  archived: { title: "Archived runs", has: (run: Run) => run.archived },
};
const runDays = computed(() =>
  [...new Set(all.value.filter(lists[list.value].has).flatMap((run) => run.day ?? []))].sort(),
);

const found = computed(() => {
  const range = days.value;
  const inRange = (day?: string) => day !== undefined && range !== null && range[0] <= day && day <= range[1];
  return all.value.filter((run) => {
    const text = [run.name, runLabel(run), runDay(run), run.driver].join(" ");
    return matches(text, search.value) && (!range || inRange(run.day));
  });
});
const runs = computed(() => found.value.filter(lists[list.value].has));
const archivedCount = computed(() => found.value.filter(lists.archived.has).length);
const otherLists = computed(() =>
  (["short", "archived"] as const).map((show) => ({
    label: lists[show].title,
    hint: String(found.value.filter(lists[show].has).length),
    select: () => router.push(listLink(show)),
  })),
);

const byDay = computed(() => sort.value.key === "started");

function startedText(run: Run) {
  if (!run.gpsTime) return "";
  return byDay.value ? timeFormat.format(run.started) : formatStarted(run);
}

const collapsed = useLocalStorage<string[]>("runs-collapsed-days", []);
const dayNames = computed(() => [...new Set(runs.value.map(runDay))]);
const allCollapsed = computed(() => dayNames.value.every((name) => collapsed.value.includes(name)));

const hasPreview = useMediaQuery("(min-width: 80rem)");
/** Kept with this entry of the history, so that Back shows the same run. */
const picked = ref<number | undefined>(history.state.picked);
/** The runs in sight, in the table's order: the first one is previewed until another is picked. */
const listed = computed(() =>
  groupRows(runs.value, sort.value, byDay.value ? runDay : undefined).flatMap((day) =>
    collapsed.value.includes(day.name) ? [] : day.rows,
  ),
);
const previewed = computed(() => listed.value.find((run) => run.id === picked.value) ?? listed.value[0]);
onBeforeRouteLeave(() => {
  history.replaceState({ ...history.state, picked: previewed.value?.id }, "");
});

function pick(run: Run) {
  if (hasPreview.value) picked.value = run.id;
  else router.push(`/runs/${run.id}`);
}

function open(event: Event) {
  const onRow = (event.target as HTMLElement).closest("tr[aria-current]");
  if (onRow && previewed.value) router.push(`/runs/${previewed.value.id}`);
}

function step(event: KeyboardEvent) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const from = (event.target as HTMLElement).closest("tr")?.querySelector<HTMLElement>("[data-run]");
  if (!by || !from) return;
  event.preventDefault();
  const links = [...document.querySelectorAll<HTMLElement>("tr:not([inert]) [data-run]")];
  links[links.indexOf(from) + by]?.focus();
}

const selected = ref<number[]>([]);
function select(id: number, on: boolean) {
  selected.value = withItem(selected.value, id, on);
}
watch(list, () => {
  selected.value = [];
});
/**
 * A search ticks the short runs again, so that nothing out of sight is archived. It watches the
 * dates in the address: `days` is a new array on every change of it, a sort included.
 */
watch(
  [list, search, () => route.query.from, () => route.query.to, car, () => recordings.value !== undefined],
  () => {
    if (list.value !== "short") return;
    selected.value = runs.value.filter(isForgettable).map((run) => run.id);
  },
  { immediate: true },
);

const picker = useTemplateRef("picker");
const logImport = useLogImport((id) => {
  picked.value = id;
});
const importing = computed(() => ["uploading", "waiting", "importing"].includes(logImport.state.value?.step ?? ""));

function importFiles(input: HTMLInputElement) {
  logImport.start([...(input.files ?? [])]);
  // Picking the same file again must still start an import.
  input.value = "";
}
</script>

<template>
  <div class="flex min-h-full flex-col">
    <UiPage :title="lists[list].title" :back="list === 'current' ? undefined : { label: 'Runs', to: listLink() }" class="flex-1">
      <template v-if="list === 'current'" #actions>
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

      <div class="flex items-start gap-10">
        <div class="grid min-w-0 flex-1 grid-cols-1 gap-5">
          <div class="flex flex-wrap items-center gap-2.5">
            <UiTextField v-model="search" type="search" label="Search runs" :placeholder="RUN_SEARCH" class="w-full sm:w-auto sm:min-w-40 sm:max-w-65 sm:flex-1">
              <Search />
            </UiTextField>
            <UiDateRange v-model="days" label="Date" :marked="runDays" />
            <div class="ml-auto flex items-center gap-1">
              <UiButton
                v-if="byDay && dayNames.length > 1"
                variant="quiet"
                size="sm"
                @click="collapsed = allCollapsed ? [] : dayNames"
              >
                {{ allCollapsed ? "Expand all" : "Collapse all" }}
              </UiButton>
              <UiMenu v-if="list === 'current'" :items="otherLists">
                <UiIconButton label="Short and archived runs"><Ellipsis /></UiIconButton>
              </UiMenu>
            </div>
          </div>

          <UiLoading v-if="error || !recordings" what="the runs" :error @retry="refetch()" />
          <p v-else-if="recordings.length === 0" class="text-faint">No runs yet</p>
          <p v-else-if="runs.length === 0" class="text-faint">
            {{ search ? `No run matches “${search}”` : "No runs" }}{{ days ? ` on ${formatDays(days)}` : "" }}{{ isNarrowed ? ` for ${car?.name}` : "" }}.
            <RouterLink v-if="list === 'current' && archivedCount" :to="listLink('archived')" class="mr-3 inline-block text-fg hover:underline">
              Show {{ countOf(archivedCount, "archived run") }}
            </RouterLink>
            <button v-if="search || days" type="button" class="cursor-pointer text-fg hover:underline" @click="router.replace({ query: { show: route.query.show, sort: route.query.sort } })">
              {{ days ? "Clear the filters" : "Clear the search" }}
            </button>
            <AllCarsButton />
          </p>
          <UiTable
            v-else
            v-model:sort="sort"
            v-model:collapsed="collapsed"
            :columns
            :rows="runs"
            :row-key="(row) => row.id"
            :group="byDay ? runDay : undefined"
            :active="(row) => hasPreview && row.id === previewed?.id"
            @pick="pick"
            @keydown="step"
            @dblclick="open"
          >
            <template #cell-select="{ row }">
              <UiCheckbox
                :model-value="selected.includes(row.id)"
                :label="`Select ${logTitle(row.name)}`"
                @update:model-value="select(row.id, $event)"
                @click.stop
              />
            </template>
            <template #cell-name="{ row }">
              <RouterLink :to="`/runs/${row.id}`" data-run class="inline-block max-w-full scroll-mt-14 truncate align-bottom hover:underline" @focus="picked = row.id">
                <span :class="nameStyle(row.name)">{{ logTitle(row.name) }}</span>
              </RouterLink>
              <span class="block text-sm text-faint sm:hidden">
                {{ [startedText(row), row.driver].filter(Boolean).join(", ") }}
              </span>
              <span v-if="row.driver" class="ml-2.5 text-sm text-faint max-sm:hidden">{{ row.driver }}</span>
            </template>
            <template #cell-topSpeed="{ row }">
              <UiValue v-if="row.topSpeed" :value="formatValue(row.topSpeed, 0)" unit="km/h" />
              <span v-else class="text-faint">–</span>
            </template>
            <template #cell-started="{ row }">
              <span v-if="!byDay && !row.gpsTime" class="text-faint">–</span>
              <template v-else>{{ startedText(row) }}</template>
            </template>
            <template #cell-duration="{ row }">{{ formatClock(row.duration, false) }}</template>
          </UiTable>
        </div>
        <div v-if="hasPreview" class="sticky top-4 w-75 flex-none">
          <RunPreview v-if="previewed" :run="previewed" :ticked="selected.length > 0" @focusin="picked = previewed.id" />
        </div>
      </div>
    </UiPage>

    <RunSelection v-model="selected" :list />
  </div>
</template>
