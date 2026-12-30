<script setup lang="ts">
import { Archive, ArrowLeftRight, Download, MessageSquarePlus } from "@lucide/vue";
import { useElementSize } from "@vueuse/core";
import { type ComponentPublicInstance, computed, nextTick, ref, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useFailure } from "../../api.ts";
import { useRunHealth } from "../../components/car/health.ts";
import RunHealth from "../../components/car/RunHealth.vue";
import { provideChartView } from "../../components/chart/useChartView.ts";
import { logTitle } from "../../components/live/logName.ts";
import NoteForm from "../../components/notes/NoteForm.vue";
import { momentRange, type Note } from "../../components/notes/notes.ts";
import {
  rangeParam,
  rangeQuery,
  useArchive,
  useRun,
  useSamples,
} from "../../components/run/queries.ts";
import RunCharts from "../../components/run/RunCharts.vue";
import RunHighlight from "../../components/run/RunHighlight.vue";
import RunLaps from "../../components/run/RunLaps.vue";
import RunMap from "../../components/run/RunMap.vue";
import RunName from "../../components/run/RunName.vue";
import RunNotes from "../../components/run/RunNotes.vue";
import RunOverview from "../../components/run/RunOverview.vue";
import RunRangeBar from "../../components/run/RunRangeBar.vue";
import RunSignals from "../../components/run/RunSignals.vue";
import { bestLap, durationOf, type Highlight, runFacts } from "../../components/run/run.ts";
import { useRunNotes } from "../../components/run/runNotes.ts";
import { useRunViews } from "../../components/run/views.ts";
import UiButton from "../../components/ui/UiButton.vue";
import UiCopyLink from "../../components/ui/UiCopyLink.vue";
import UiDialog from "../../components/ui/UiDialog.vue";
import UiFacts from "../../components/ui/UiFacts.vue";
import UiIconButton from "../../components/ui/UiIconButton.vue";
import UiLoading from "../../components/ui/UiLoading.vue";
import UiPage from "../../components/ui/UiPage.vue";
import UiSelect from "../../components/ui/UiSelect.vue";
import UiStatus from "../../components/ui/UiStatus.vue";
import UiTabs from "../../components/ui/UiTabs.vue";
import { useQueryParam } from "../../composables/useQueryParam.ts";
import { mainNav, teamNav } from "../../navigation.ts";
import { allOf, chartableSignals, pickedOf } from "../../signals.ts";

const route = useRoute("/runs/[id]");
const router = useRouter();
const loaded = useRun(() => route.params.id);
const { param, hasTrack, distance, place, laps, lapsRead, toggleLap, gates, sectors, linesFailure } =
  loaded;
const { data: run, error: runError, refetch: readRun } = loaded.run;
const { data: track, error: trackError, refetch: readTrack } = loaded.track;
const { error: lapsError, refetch: readLaps } = loaded.lapQuery;

const from = router.resolve(history.state.back ?? "/runs");
const page = [...mainNav, ...teamNav].find(({ to }) => to === from.path);
const back = page ? { label: page.label, to: from.fullPath } : { label: "Runs", to: "/runs" };

const { mutate: sendArchived, isPending: archiving, error: archiveError } = useArchive();
const archiveFailure = useFailure(archiveError);
const setArchived = (archived: boolean) =>
  sendArchived({ runs: [Number(route.params.id)], archived });

const duration = computed(() => (run.value ? durationOf(run.value) : 0));
const groups = computed(() => chartableSignals(run.value?.signals ?? []));
const signals = computed(() => allOf(groups.value));

const { name: viewName, view } = useRunViews();
const shown = computed(() => pickedOf(signals.value, view.value.signals));
const highlight = ref<Highlight | null>(null);
const loadedNames = computed(() => {
  const names = shown.value.map((signal) => signal.name);
  const extra = highlight.value?.signal;
  return extra && !names.includes(extra) ? [...names, extra] : names;
});

const range = computed<[number, number] | null>({
  get: () => rangeParam(route.query.from, route.query.to),
  set: (seconds) => {
    const kept = { ...route.query, from: undefined, to: undefined };
    router.replace({ query: { ...kept, ...rangeQuery(seconds) } });
  },
});
const chartView = provideChartView(range, () => [0, duration.value], 0.02);
const hovered = ref<number | null>(null);
const notes = useRunNotes({
  runId: () => route.params.id,
  duration: () => duration.value,
  range: () => range.value,
  cursor: () => cursor.value,
});
const { opened, writing } = notes;
const pointed = computed(() => hovered.value ?? notes.linked.value?.at ?? null);
const cursor = computed(() => pointed.value ?? chartView.view.value?.[0] ?? 0);
const { data: health } = useRunHealth(() => route.params.id);
const tabParam = useQueryParam("tab", "charts");
const tab = computed<"charts" | "laps" | "car">({
  get: () => (tabParam.value === "laps" || tabParam.value === "car" ? tabParam.value : "charts"),
  set: (value) => {
    tabParam.value = value;
  },
});
const tabs = useTemplateRef<ComponentPublicInstance>("tabs");
watch(tab, () => tabs.value?.$el.firstElementChild.scrollIntoView({ block: "nearest" }));
watch(param, () => {
  hovered.value = null;
});
watch(chartView.view, (shown) => {
  const at = hovered.value;
  if (shown && at !== null && (at < shown[0] || at > shown[1])) hovered.value = null;
});

const parked = computed(() => track.value !== undefined && !hasTrack.value);
const charts = useTemplateRef("charts");
const { width } = useElementSize(() => charts.value?.$el);
const { data: samples, error } = useSamples({
  param,
  names: loadedNames,
  range,
  width,
  duration,
});
const failure = useFailure(error);

const overviewSignal = computed(
  () => signals.value.find((signal) => signal.name === "gps_speed") ?? signals.value[0],
);

const best = computed(() => bestLap(laps.value));

const meta = computed(() =>
  run.value ? runFacts(run.value, distance.value, laps.value) : [],
);

function showPart(part: [number, number]) {
  chartView.show(part);
  tab.value = "charts";
}

function showNote({ id, at }: Note) {
  notes.picked.value = id;
  if (at !== null) {
    showPart(momentRange(at, duration.value));
    hovered.value = at;
  }
  scrollToNote(id);
}

async function scrollToNote(id: number) {
  await nextTick();
  document.getElementById(`note-${id}`)?.scrollIntoView({ block: "nearest" });
}

async function written(id?: number) {
  writing.value = undefined;
  if (id === undefined) return;
  notes.picked.value = id;
  if (tab.value !== "car") return;
  await router.replace({ query: { ...route.query, tab: undefined } });
  scrollToNote(id);
}

function retryLaps() {
  if (trackError.value) readTrack();
  if (lapsError.value) readLaps();
}

function onCursor(index: number | null) {
  const time = index === null ? undefined : samples.value?.time[index];
  if (time !== undefined) hovered.value = time;
}
</script>

<template>
  <UiPage v-if="run" :title="logTitle(run.name)" :back>
    <template #title><RunName :run tag="h1" /></template>
    <template #actions>
      <UiButton shortcut="N" @click="notes.write"><MessageSquarePlus />Add note</UiButton>
      <UiButton :to="{ path: '/compare', query: { runs: route.params.id } }">
        <ArrowLeftRight /><span class="max-sm:sr-only">Compare</span>
      </UiButton>
      <UiButton :to="{ path: '/export', query: { runs: route.params.id, ...rangeQuery(range) } }">
        <Download /><span class="max-sm:sr-only">Export</span>
      </UiButton>
      <UiCopyLink />
      <UiIconButton v-if="!run.archived" label="Archive this run" :disabled="archiving" @click="setArchived(true)">
        <Archive />
      </UiIconButton>
    </template>
    <template #details>
      <div v-if="run.archived" class="flex items-center gap-3">
        <UiStatus tone="off">Archived</UiStatus>
        <UiButton size="sm" :disabled="archiving" @click="setArchived(false)">Restore</UiButton>
      </div>
      <p v-if="archiveFailure" role="alert" class="text-crit">{{ archiveFailure }}</p>
      <UiFacts :items="meta" />
    </template>

    <p v-if="linesFailure" role="alert" class="text-crit">{{ linesFailure }}</p>
    <UiTabs
      ref="tabs"
      v-model="tab"
      :tabs="[
        { label: 'Charts', value: 'charts' },
        { label: 'Laps', value: 'laps' },
        { label: 'Car problems', value: 'car', count: health?.problems.length || undefined },
      ]"
    >
      <template v-if="tab === 'charts'" #controls>
        <RunSignals v-model:view="viewName" v-model:shown="view.signals" :groups :run-id="route.params.id" />
      </template>
      <template v-else-if="tab === 'laps' && best" #controls>
        <UiSelect
          v-model="sectors"
          label="Sectors"
          class="w-36"
          :options="[
            { label: 'None', value: '1' },
            { label: '2', value: '2' },
            { label: '3', value: '3' },
            { label: '4', value: '4' },
          ]"
        />
        <UiButton :to="{ path: '/compare', query: { runs: `${route.params.id},${route.params.id}` } }">
          <ArrowLeftRight />Compare laps
        </UiButton>
      </template>
      <template #charts>
        <div class="flex flex-col gap-8" :class="{ '@4xl:flex-row @4xl:items-start': !parked }">
          <RunCharts
            ref="charts"
            :run-id="route.params.id"
            class="min-w-0 flex-1"
            :view
            :groups
            :samples
            :highlight
            :moment="opened?.at ?? undefined"
            @cursor="onCursor"
          >
            <RunRangeBar :laps>
              <RunOverview
                v-if="overviewSignal"
                :run-id="route.params.id"
                :signal="overviewSignal.name"
                :duration
                :laps
                :notes="notes.notes.value"
                @note="showNote"
              />
            </RunRangeBar>
            <p v-if="failure" role="alert" class="text-crit">{{ failure }}</p>
          </RunCharts>
          <aside :class="parked ? 'contents' : 'grid grid-cols-1 items-start gap-4 @2xl:@max-4xl:grid-cols-2 @2xl:@max-4xl:gap-x-8 @4xl:sticky @4xl:top-4 @4xl:w-80 @4xl:flex-none'">
            <template v-if="track && hasTrack">
              <RunMap
                :track
                :laps
                :gates
                :range="chartView.view.value"
                :cursor
                :at="pointed"
                :laps-read="lapsRead"
                @place="place"
              />
            </template>
            <RunHighlight v-model="highlight" :run-id="route.params.id" :signals :class="{ '@max-4xl:order-first @2xl:@max-4xl:col-span-2': !parked }" />
            <RunNotes
              v-if="notes.notes.value.length"
              :class="{ 'max-w-3xl': parked }"
              :notes="notes.notes.value"
              :open-id="opened?.id"
              @pick="showNote"
            />
          </aside>
        </div>
      </template>
      <template #laps>
        <UiLoading
          v-if="trackError || lapsError || !track || !lapsRead"
          what="the laps"
          :error="trackError ?? lapsError"
          @retry="retryLaps"
        />
        <RunLaps
          v-else
          :run-id="route.params.id"
          :laps
          :best
          :track="hasTrack ? track : undefined"
          :gates
          @pick="showPart"
          @skip="toggleLap"
          @place="place"
        >
          <RunNotes v-if="notes.notes.value.length" :notes="notes.notes.value" :open-id="opened?.id" @pick="showNote" />
        </RunLaps>
      </template>
      <template #car>
        <RunHealth :run-id="route.params.id" />
      </template>
    </UiTabs>

    <UiDialog v-if="writing !== undefined" open title="New note" @update:open="writing = undefined">
      <NoteForm :target="{ runId: Number(route.params.id), at: writing }" @done="written" />
    </UiDialog>
  </UiPage>
  <UiPage v-else title="Run" :back>
    <UiLoading what="the run" :error="runError" @retry="readRun()" />
  </UiPage>
</template>
