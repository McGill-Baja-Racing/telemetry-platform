<script setup lang="ts">
import { Download, Link } from "@lucide/vue";
import { useQuery } from "@tanstack/vue-query";
import { useClipboard, useElementSize } from "@vueuse/core";
import { computed, ref, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useFailure } from "../../api.ts";
import { provideChartView } from "../../components/chart/useChartView.ts";
import { indexAt } from "../../components/chart/view.ts";
import {
  rangeParam,
  readSamples,
  secondsParam,
  useRun,
  useSamples,
} from "../../components/run/queries.ts";
import RunCharts from "../../components/run/RunCharts.vue";
import RunHighlight from "../../components/run/RunHighlight.vue";
import RunLaps from "../../components/run/RunLaps.vue";
import RunName from "../../components/run/RunName.vue";
import RunRangeBar from "../../components/run/RunRangeBar.vue";
import RunSignals from "../../components/run/RunSignals.vue";
import {
  bestLap,
  durationOf,
  equalSectors,
  type Highlight,
  lapAt,
  runFacts,
} from "../../components/run/run.ts";
import TrackMap from "../../components/run/TrackMap.vue";
import { useRunViews } from "../../components/run/views.ts";
import UiButton from "../../components/ui/UiButton.vue";
import UiPage from "../../components/ui/UiPage.vue";
import UiSegmented from "../../components/ui/UiSegmented.vue";
import UiTabs from "../../components/ui/UiTabs.vue";
import { formatValue, testDay } from "../../format.ts";
import { chartableSignals } from "../../signals.ts";

const route = useRoute("/runs/[id]");
const router = useRouter();
const loaded = useRun(() => route.params.id);
const { param, hasTrack, distance, lines, place, laps, toggleLap, gates } = loaded;
const { data: run } = loaded.run;
const { data: track } = loaded.track;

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
    const query = seconds ? { from: secondsParam(seconds[0]), to: secondsParam(seconds[1]) } : {};
    router.replace({ query });
  },
});
const chartView = provideChartView(range, () => [0, duration.value], 0.02);
const { copy, copied } = useClipboard({ copiedDuring: 2000 });
/** The address has the range in it, so the link shows what is shown here. */
const copyLink = () => copy(location.href);
/**
 * Seconds from the start of the run under the cursor: the start of what is shown until a chart is
 * hovered, so the values there show at once.
 */
const hovered = ref<number | null>(null);
const cursor = computed(() => hovered.value ?? chartView.view.value?.[0] ?? 0);
const tab = ref<"charts" | "laps">("charts");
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
      { label: run.gpsTime ? testDay(run.startedAt) : 'No GPS time', to: '/runs' },
    ]"
  >
    <template #title><RunName :run tag="h1" /></template>
    <template #actions>
      <UiButton @click="copyLink"><Link />{{ copied ? "Copied" : "Copy link" }}</UiButton>
      <UiButton :to="{ path: '/export', query: { runs: route.params.id, ...route.query } }">
        <Download />Export
      </UiButton>
    </template>
    <template #details>
      <dl class="flex flex-wrap gap-x-6 gap-y-1">
        <div v-for="item in meta" :key="item.label" class="flex items-baseline gap-2">
          <dt class="text-sm text-faint">{{ item.label }}</dt>
          <dd class="num font-medium whitespace-nowrap">{{ item.value }} {{ item.unit }}</dd>
        </div>
      </dl>
    </template>

    <UiTabs
      v-model="tab"
      :tabs="[
        { label: 'Charts', value: 'charts' },
        { label: 'Laps', value: 'laps', count: laps.length },
      ]"
    >
      <template v-if="tab === 'charts'" #controls>
        <RunSignals v-model:view="viewName" v-model:shown="view.signals" :groups :run-id="route.params.id" />
      </template>
      <template #charts>
        <div class="flex gap-8" :class="parked ? 'flex-col-reverse' : 'flex-col @4xl:flex-row @4xl:items-start'">
          <RunCharts
            ref="charts"
            :run-id="route.params.id"
            class="min-w-0 flex-1"
            v-model:shown="view.signals"
            v-model:settings="view.charts"
            :groups
            :samples
            :highlight
            :cursor
            @cursor="onCursor"
          >
            <RunRangeBar :laps :duration :overview />
            <p v-if="failure" role="alert" class="text-crit">{{ failure }}</p>
          </RunCharts>
          <aside class="grid grid-cols-1 gap-4" :class="{ '@4xl:sticky @4xl:top-4 @4xl:w-80 @4xl:flex-none': !parked }">
            <template v-if="track && hasTrack">
              <TrackMap :track :range="chartView.view.value" :cursor :gates @place="place" />
              <p class="num text-muted">
                {{ gates.length ? where : "Click the track to set the start line" }}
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
            <RunHighlight v-model="highlight" :run-id="route.params.id" :signals />
          </aside>
        </div>
      </template>
      <template #laps>
        <RunLaps :run-id="route.params.id" :laps :best :track="hasTrack ? track : undefined" @pick="showPart" @skip="toggleLap" />
      </template>
    </UiTabs>
  </UiPage>
</template>
