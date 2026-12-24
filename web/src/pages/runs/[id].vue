<script setup lang="ts">
import { Archive, ArrowLeftRight, Check, Download, Link, MessageSquarePlus } from "@lucide/vue";
import { useQuery } from "@tanstack/vue-query";
import { useClipboard, useElementSize } from "@vueuse/core";
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useFailure } from "../../api.ts";
import { useRunHealth } from "../../components/car/health.ts";
import RunHealth from "../../components/car/RunHealth.vue";
import { provideChartView } from "../../components/chart/useChartView.ts";
import { indexAt } from "../../components/chart/view.ts";
import NoteForm from "../../components/notes/NoteForm.vue";
import { momentRange, type Note } from "../../components/notes/notes.ts";
import {
  rangeParam,
  rangeQuery,
  readSamples,
  useArchive,
  useRun,
  useSamples,
} from "../../components/run/queries.ts";
import RunCharts from "../../components/run/RunCharts.vue";
import RunHighlight from "../../components/run/RunHighlight.vue";
import RunLaps from "../../components/run/RunLaps.vue";
import RunName from "../../components/run/RunName.vue";
import RunNotes from "../../components/run/RunNotes.vue";
import RunRangeBar from "../../components/run/RunRangeBar.vue";
import RunSignals from "../../components/run/RunSignals.vue";
import {
  bestLap,
  durationOf,
  equalSectors,
  type Highlight,
  lapAt,
  runDay,
  runFacts,
} from "../../components/run/run.ts";
import { useRunNotes } from "../../components/run/runNotes.ts";
import TrackMap from "../../components/run/TrackMap.vue";
import { useRunViews } from "../../components/run/views.ts";
import UiButton from "../../components/ui/UiButton.vue";
import UiDialog from "../../components/ui/UiDialog.vue";
import UiFacts from "../../components/ui/UiFacts.vue";
import UiIconButton from "../../components/ui/UiIconButton.vue";
import UiPage from "../../components/ui/UiPage.vue";
import UiSegmented from "../../components/ui/UiSegmented.vue";
import UiStatus from "../../components/ui/UiStatus.vue";
import UiTabs from "../../components/ui/UiTabs.vue";
import { formatValue } from "../../format.ts";
import { chartableSignals } from "../../signals.ts";

const route = useRoute("/runs/[id]");
const router = useRouter();
const loaded = useRun(() => route.params.id);
const { param, hasTrack, distance, lines, place, laps, lapsRead, toggleLap, gates, linesFailure } =
  loaded;
const { data: run } = loaded.run;
const { data: track } = loaded.track;

const { mutate: sendArchived, isPending: archiving, error: archiveError } = useArchive();
const archiveFailure = useFailure(archiveError);
const setArchived = (archived: boolean) =>
  sendArchived({ runs: [Number(route.params.id)], archived });

const duration = computed(() => (run.value ? durationOf(run.value) : 0));
const groups = computed(() => chartableSignals(run.value?.signals ?? []));
const signals = computed(() => [...groups.value.values()].flat());

/** Kept from one run to the next. */
const { name: viewName, view } = useRunViews();
const shown = computed(() => signals.value.filter((signal) => view.value.signals.includes(signal.name)));
const highlight = ref<Highlight | null>(null);
/** The shown signals, and the highlighted one to find its moments even when it is not shown. */
const loadedNames = computed(() => {
  const names = shown.value.map((signal) => signal.name);
  const extra = highlight.value?.signal;
  return extra && !names.includes(extra) ? [...names, extra] : names;
});

/** Seconds from the start of the run that the charts settle on, kept in the address; null for all. */
const range = computed<[number, number] | null>({
  get: () => rangeParam(route.query.from, route.query.to),
  set: (seconds) => {
    router.replace({ query: rangeQuery(seconds) });
  },
});
const chartView = provideChartView(range, () => [0, duration.value], 0.02);
const { copy, copied } = useClipboard({ copiedDuring: 2000 });
/** The address has the range in it, so the link shows what is shown here. */
const copyLink = () => copy(location.href);
/** Seconds from the start of the run under the cursor, or null until a chart is hovered. */
const hovered = ref<number | null>(null);
const notes = useRunNotes({
  runId: () => route.params.id,
  duration: () => duration.value,
  range: () => range.value,
  cursor: () => cursor.value,
});
const { opened, writing } = notes;
/** Until a chart is hovered, the moment of the note linked to, or the start of what is shown. */
const cursor = computed(
  () => hovered.value ?? notes.linked.value?.at ?? chartView.view.value?.[0] ?? 0,
);
const { data: health } = useRunHealth(() => route.params.id);
const tab = ref<"charts" | "laps" | "car">("charts");
watch(param, () => {
  hovered.value = null;
});
watch(chartView.view, (shown) => {
  const at = hovered.value;
  if (shown && at !== null && (at < shown[0] || at > shown[1])) hovered.value = null;
});

/** Known not to have driven: without a map, the charts take the whole width. */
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

/** The whole run's speed, or its first signal, for the strip above the charts. */
const overviewSignal = computed(
  () => signals.value.find((signal) => signal.name === "gps_speed") ?? signals.value[0],
);
const { data: overviewSamples } = useQuery({
  queryKey: ["overview", param, overviewSignal],
  queryFn: () => readSamples(param.value, [overviewSignal.value.name], 500, null),
  enabled: computed(() => overviewSignal.value !== undefined),
});
const overview = computed(() => {
  const data = overviewSamples.value;
  const values = data?.values[overviewSignal.value?.name ?? ""];
  return data && values ? { time: data.time, values } : undefined;
});

const best = computed(() => bestLap(laps.value));

const meta = computed(() =>
  run.value ? runFacts(run.value, distance.value, laps.value) : [],
);

function distanceAt(seconds: number) {
  const fixes = track.value;
  if (!fixes) return 0;
  return fixes.distance[indexAt(fixes.time, seconds)] ?? 0;
}

const where = computed(() => {
  const at = cursor.value;
  const index = lapAt(laps.value, at);
  if (index < 0) return `${formatValue(distanceAt(at) / 1000, 2)} km into the run`;
  return `${Math.round(distanceAt(at) - distanceAt(laps.value[index].start))} m into lap ${index + 1}`;
});

/** How many sectors the laps have: a new number spreads their lines evenly over the best lap. */
const sectors = computed({
  get: () => String(gates.value.length),
  set: (count) => {
    if (!track.value || !best.value) return;
    lines.value = [lines.value[0], ...equalSectors(track.value, best.value, Number(count))];
  },
});

function showPart(part: [number, number]) {
  chartView.show(part);
  tab.value = "charts";
}

/** Opens a note, in sight in its list, and shows its moment if it has one. */
async function showNote({ id, at }: Note) {
  notes.picked.value = id;
  if (at !== null) {
    showPart(momentRange(at, duration.value));
    hovered.value = at;
  }
  await nextTick();
  document.getElementById(`note-${id}`)?.scrollIntoView({ block: "nearest" });
}

function written(id?: number) {
  writing.value = undefined;
  if (id !== undefined) notes.picked.value = id;
}

function onCursor(index: number | null) {
  const time = index === null ? undefined : samples.value?.time[index];
  if (time !== undefined) hovered.value = time;
}
</script>

<template>
  <UiPage
    v-if="run"
    :parents="[
      { label: 'Runs', to: '/runs' },
      { label: runDay(run), to: '/runs' },
    ]"
  >
    <template #title><RunName :run tag="h1" /></template>
    <template #actions>
      <UiButton shortcut="N" @click="notes.write"><MessageSquarePlus />Add note</UiButton>
      <UiButton :to="{ path: '/compare', query: { runs: route.params.id } }">
        <ArrowLeftRight /><span class="max-sm:sr-only">Compare</span>
      </UiButton>
      <UiButton :to="{ path: '/export', query: { runs: route.params.id, ...route.query } }">
        <Download /><span class="max-sm:sr-only">Export</span>
      </UiButton>
      <UiButton @click="copyLink">
        <component :is="copied ? Check : Link" /><span class="max-sm:sr-only">{{ copied ? "Copied" : "Copy link" }}</span>
      </UiButton>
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
      v-model="tab"
      :tabs="[
        { label: 'Charts', value: 'charts' },
        { label: 'Laps', value: 'laps', count: laps.length },
        { label: 'Car', value: 'car', count: health?.problems.length || undefined },
      ]"
    >
      <template v-if="tab === 'charts'" #controls>
        <RunSignals v-model:view="viewName" v-model:shown="view.signals" :groups :run-id="route.params.id" />
      </template>
      <template #charts>
        <div class="flex flex-col gap-8" :class="{ '@4xl:flex-row @4xl:items-start': !parked }">
          <RunCharts
            ref="charts"
            :run-id="route.params.id"
            class="min-w-0 flex-1"
            v-model:shown="view.signals"
            v-model:settings="view.charts"
            :groups
            :samples
            :highlight
            :moment="opened?.at ?? undefined"
            @cursor="onCursor"
          >
            <RunRangeBar :laps :duration :overview :notes="notes.notes.value" @note="showNote" />
            <p v-if="failure" role="alert" class="text-crit">{{ failure }}</p>
          </RunCharts>
          <!-- A parked run has no column: the highlight goes above the charts, the notes below. -->
          <aside :class="parked ? 'contents' : 'grid grid-cols-1 gap-4 @4xl:sticky @4xl:top-4 @4xl:w-80 @4xl:flex-none'">
            <template v-if="track && hasTrack">
              <TrackMap :track :range="chartView.view.value" :cursor :gates @place="place" />
              <p class="num text-muted">
                {{ gates.length || !lapsRead ? where : "Click the track to set the start line" }}
              </p>
              <div v-if="best" class="flex items-center justify-between gap-4">
                <span class="text-muted">Sectors</span>
                <UiSegmented
                  v-model="sectors"
                  label="Sectors"
                  :options="[
                    { label: 'None', value: '1' },
                    { label: '2', value: '2' },
                    { label: '3', value: '3' },
                    { label: '4', value: '4' },
                  ]"
                />
              </div>
            </template>
            <RunHighlight v-model="highlight" :run-id="route.params.id" :signals :class="{ 'order-first': parked }" />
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
        <RunLaps :run-id="route.params.id" :laps :best :track="hasTrack ? track : undefined" @pick="showPart" @skip="toggleLap" />
      </template>
      <template #car>
        <RunHealth :run-id="route.params.id" @show="tab = 'charts'" />
      </template>
    </UiTabs>

    <UiDialog v-if="writing !== undefined" open title="New note" @update:open="writing = undefined">
      <NoteForm :target="{ runId: Number(route.params.id), at: writing }" @done="written" />
    </UiDialog>
  </UiPage>
</template>
