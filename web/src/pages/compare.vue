<script setup lang="ts">
import { useElementSize, useLocalStorage } from "@vueuse/core";
import { computed, ref, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { provideChartView } from "../components/chart/useChartView.ts";
import type { Range } from "../components/chart/view.ts";
import { type Axis, align, axisEnd, type LapData } from "../components/compare/align.ts";
import CompareCharts from "../components/compare/CompareCharts.vue";
import CompareMap from "../components/compare/CompareMap.vue";
import CompareResults from "../components/compare/CompareResults.vue";
import CompareRun from "../components/compare/CompareRun.vue";
import { useComparison } from "../components/compare/useComparison.ts";
import { listParam, pointsFor, useRecordings } from "../components/run/queries.ts";
import { durationOf, type Lap, runOptions } from "../components/run/run.ts";
import SignalPicker from "../components/run/SignalPicker.vue";
import TrackMap from "../components/run/TrackMap.vue";
import UiCopyLink from "../components/ui/UiCopyLink.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiSection from "../components/ui/UiSection.vue";
import UiSegmented from "../components/ui/UiSegmented.vue";
import { useCars } from "../composables/useCars.ts";
import { useQueryParam } from "../composables/useQueryParam.ts";
import { formatClock, formatLap } from "../format.ts";
import { allOf, chartableSignals, pickedOf } from "../signals.ts";

const route = useRoute("/compare");
const router = useRouter();

/** `?runs=20,21&laps=6,5&signals=gps_speed&axis=time`, laps counted from 1. */
const ids = computed(() => listParam(route.query.runs).map((id) => id || undefined));
const numbers = computed(() => listParam(route.query.laps).map((n) => Number(n) || undefined));

const ownNames = useLocalStorage("compare-signals", ["gps_speed", "engine_rpm", "mpu_accel_z"]);
/** Those of the address, else the reader's own, which only a pick of theirs changes. */
const shownNames = computed({
  get: () =>
    "signals" in route.query ? listParam(route.query.signals).filter(Boolean) : ownNames.value,
  set: (names) => {
    ownNames.value = names;
    writeSignals();
  },
});
function writeSignals() {
  router.replace({ query: { ...route.query, signals: ownNames.value.join(",") } });
}
// So that the link to copy always says which signals are shown.
watch(
  () => ids.value[0] && ids.value[1] && !("signals" in route.query),
  (missing) => missing && writeSignals(),
  { immediate: true },
);

const charts = useTemplateRef("charts");
const { width } = useElementSize(charts);
/** Kept while the charts are away, or a failed read would be asked again without end. */
const points = computed<number>((previous) =>
  width.value > 0 ? pointsFor(width.value) : (previous ?? 0),
);

const { sides, whole } = useComparison({ ids, numbers, signals: shownNames, points });
const [first, second] = sides;

function change(side: number, run: string | undefined, lap?: number) {
  const runs = sides.map((each, i) => (i === side ? run : each.id) ?? "");
  const laps = sides.map((each, i) => (i === side ? lap : each.number) ?? "");
  router.replace({
    query: {
      ...route.query,
      runs: runs.join(","),
      laps: laps.some(Boolean) ? laps.join(",") : undefined,
    },
  });
}

const { data: recordings } = useRecordings();
const { isShown } = useCars();
const options = computed(() =>
  runOptions(
    (recordings.value ?? []).filter((run) => isShown(run) || ids.value.includes(String(run.id))),
  ).map(({ text, ...option }) => option),
);

const groups = computed(() => {
  const [own, other] = sides.map((side) => side.run?.signals ?? []);
  const common = new Set(other.map((signal) => signal.name));
  return chartableSignals(own.filter((signal) => common.has(signal.name)));
});
const shown = computed(() => pickedOf(allOf(groups.value), shownNames.value));

const labels = computed((): [string, string] => {
  if (whole.value) return ["First run", "Second run"];
  const [a, b] = sides.map((side) => `Lap ${side.number}`);
  return a === b ? [`${a}, first`, `${b}, second`] : [a, b];
});
const comparable = computed(() => sides.every((side) => side.ready));
const pending = computed(
  () => !comparable.value && sides.every((side) => side.id && !side.problem),
);
const title = computed(() => {
  if (!comparable.value) return "Compare";
  return whole.value ? "Compare runs" : `Lap ${first.number} against lap ${second.number}`;
});

function timeOf({ lap, run }: (typeof sides)[number]) {
  if (whole.value) return run && formatClock(durationOf(run), false);
  return lap && formatLap(lap.end - lap.start);
}

/** A run without laps leaves nothing to pick on either side. */
const lapless = computed(() => sides.some((side) => side.ready && side.laps.length === 0));
const stale = computed(() => !sides.every((side) => side.data));
/** Those shown before stay while the next ones load. */
const laps = computed<[LapData, LapData] | undefined>((previous) => {
  if (!comparable.value) return undefined;
  const [a, b] = sides.map((side) => side.data);
  return a && b ? [a, b] : previous;
});

const canDistance = computed(() => sides.every((side) => side.distance !== undefined));
const pickedAxis = useQueryParam("axis");
const axis = computed({
  get: (): Axis => {
    if (!canDistance.value) return "time";
    const { value } = pickedAxis;
    if (value === "time" || value === "distance") return value;
    return whole.value ? "time" : "distance";
  },
  set: (next) => {
    pickedAxis.value = next;
  },
});
const unlined = computed(() =>
  canDistance.value ? sides.find((side) => side.unlined) : undefined,
);

const zoomed = ref<Range | null>(null);
const chartView = provideChartView(
  zoomed,
  () => (laps.value ? [0, axisEnd(axis.value, laps.value)] : [0, 0]),
  0.02,
);
/** Where the cursor was last, on the axis. */
const hovered = ref<number>();
watch([axis, () => first.id, () => first.number, () => second.id, () => second.number], () => {
  chartView.show(null);
  hovered.value = undefined;
});
const aligned = computed(
  () => laps.value && align(axis.value, laps.value, points.value, chartView.shown.value),
);

function hover(index: number | null) {
  if (index !== null) hovered.value = aligned.value?.x[index];
}

const lapPair = computed((): [Lap, Lap] | undefined =>
  !whole.value && first.lap && second.lap ? [first.lap, second.lap] : undefined,
);
const mapped = computed(() => {
  const [a, b] = sides.map(({ lap, track }) => lap && track && { lap, track });
  return !whole.value && a && b ? ([a, b] as const) : undefined;
});
const runSizes = computed(() =>
  sides.map(({ run, distance }) => ({ seconds: run ? durationOf(run) : 0, metres: distance })),
);
</script>

<template>
  <UiPage :title :back="{ label: 'Runs', to: '/runs' }">
    <template v-if="comparable || pending" #actions>
      <div class="contents" :class="{ invisible: pending }">
        <template v-if="pending || canDistance">
          <span class="text-faint max-sm:sr-only">Align by</span>
          <UiSegmented
            v-model="axis"
            label="Align by"
            :options="[
              { label: 'Distance', value: 'distance' },
              { label: 'Time', value: 'time' },
            ]"
          />
        </template>
        <SignalPicker v-model:shown="shownNames" :groups />
        <UiCopyLink />
      </div>
    </template>

    <p v-if="first.linesFailure" role="alert" class="text-crit">{{ first.linesFailure }}</p>
    <section class="grid grid-cols-1 border-y border-line @4xl:grid-cols-2">
      <CompareRun
        v-for="(side, index) in sides"
        :key="index"
        :class="index === 0 ? '@4xl:pr-6' : 'border-line @max-4xl:border-t @4xl:border-l @4xl:pl-6'"
        :id="side.id"
        :runs="options"
        :run="side.run"
        :laps="lapless ? [] : side.laps"
        :number="whole ? undefined : side.number"
        :time="timeOf(side)"
        :problem="side.problem"
        @run="change(index, $event)"
        @lap="change(index, side.id, $event)"
      />
    </section>

    <section v-if="comparable" class="grid grid-cols-1 gap-8 @4xl:grid-cols-5 @4xl:items-start">
      <div ref="charts" class="grid min-w-0 grid-cols-1 gap-4 @4xl:col-span-3">
        <CompareCharts
          v-if="aligned"
          :class="{ 'opacity-50 transition-opacity delay-150': stale }"
          :aligned
          :signals="shown"
          :labels
          :axis
          @cursor="hover"
        />
        <p v-if="shown.length === 0" class="text-faint">Pick signals to chart</p>
        <p v-else-if="!aligned" class="text-faint">Loading…</p>
      </div>
      <div
        class="contents @4xl:sticky @4xl:top-4 @4xl:col-span-2 @4xl:grid @4xl:grid-cols-1 @4xl:gap-6"
      >
        <UiSection v-if="unlined?.unlined" title="Compare laps" class="@max-4xl:order-first">
          <p class="text-faint">Click the track to set the start line</p>
          <div class="max-w-160"><TrackMap :track="unlined.unlined" @place="unlined.place" /></div>
        </UiSection>
        <CompareMap
          v-if="mapped"
          class="@max-4xl:order-first"
          :sides="mapped"
          :gates="first.gates"
          :axis
          :at="hovered ?? chartView.shown.value[0]"
        />
        <CompareResults
          v-if="whole || lapPair"
          :laps="lapPair"
          :runs="runSizes"
          :stats="[first.stats, second.stats]"
          :signals="shown"
          :labels
        />
      </div>
    </section>
    <p v-else-if="pending" class="text-faint">Loading…</p>
  </UiPage>
</template>
