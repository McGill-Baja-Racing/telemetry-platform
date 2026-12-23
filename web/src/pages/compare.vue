<script setup lang="ts">
import { Check, Link } from "@lucide/vue";
import { useClipboard, useElementSize, useLocalStorage } from "@vueuse/core";
import { computed, ref, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { provideChartView } from "../components/chart/useChartView.ts";
import type { Range } from "../components/chart/view.ts";
import { type Aligned, type Axis, align, axisEnd } from "../components/compare/align.ts";
import CompareCharts from "../components/compare/CompareCharts.vue";
import CompareResults from "../components/compare/CompareResults.vue";
import CompareRun from "../components/compare/CompareRun.vue";
import { useComparison } from "../components/compare/useComparison.ts";
import { listParam, pointsFor, useRecordings } from "../components/run/queries.ts";
import { durationOf, type Lap, runOptions } from "../components/run/run.ts";
import TrackMap from "../components/run/TrackMap.vue";
import UiButton from "../components/ui/UiButton.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiSection from "../components/ui/UiSection.vue";
import UiSegmented from "../components/ui/UiSegmented.vue";
import UiSignalToggle from "../components/ui/UiSignalToggle.vue";
import { useCars } from "../composables/useCars.ts";
import { formatClock, formatLap } from "../format.ts";
import { chartableSignals } from "../signals.ts";

const route = useRoute("/compare");
const router = useRouter();

/** `?runs=20,21&laps=6,5`, laps counted from 1. A run without a lap shows its best one. */
const ids = computed(() => listParam(route.query.runs).map((id) => id || undefined));
const numbers = computed(() => listParam(route.query.laps).map((n) => Number(n) || undefined));

/** Kept from one comparison to the next. */
const shownNames = useLocalStorage("compare-signals", ["gps_speed", "engine_rpm", "mpu_accel_z"]);

const charts = useTemplateRef("charts");
const { width } = useElementSize(charts);
const points = computed(() => (width.value > 0 ? pointsFor(width.value) : 0));

const { sides, whole } = useComparison({ ids, numbers, signals: shownNames, points });
const [first, second] = sides;

/** The other side keeps the lap it shows, even when it was picked by default. */
function change(side: number, run: string | undefined, lap?: number) {
  const runs = sides.map((each, i) => (i === side ? run : each.id) ?? "");
  const laps = sides.map((each, i) => (i === side ? lap : each.number) ?? "");
  const query: Record<string, string> = { runs: runs.join(",") };
  if (laps.some(Boolean)) query.laps = laps.join(",");
  router.replace({ query });
}

const { data: recordings } = useRecordings();
const { isShown } = useCars();
/** A run already picked stays, whatever its car. */
const options = computed(() =>
  runOptions(
    (recordings.value ?? []).filter((run) => isShown(run) || ids.value.includes(String(run.id))),
  ),
);

/** The signals both runs have. */
const groups = computed(() => {
  const [own, other] = sides.map((side) => side.run?.signals ?? []);
  const common = new Set(other.map((signal) => signal.name));
  return chartableSignals(own.filter((signal) => common.has(signal.name)));
});
const shown = computed(() =>
  [...groups.value.values()].flat().filter((signal) => shownNames.value.includes(signal.name)),
);

function show(name: string, on: boolean) {
  shownNames.value = on ? [...shownNames.value, name] : shownNames.value.filter((n) => n !== name);
}

const labels = computed((): [string, string] => {
  if (whole.value) return ["First run", "Second run"];
  const [a, b] = sides.map((side) => `Lap ${side.number}`);
  return a === b ? [`${a}, first`, `${b}, second`] : [a, b];
});
const title = computed(() => {
  if (whole.value) return "Compare runs";
  return first.number && second.number
    ? `Lap ${first.number} against lap ${second.number}`
    : "Compare laps";
});

/** What heads a side: the time of its lap, or of its run. */
function timeOf({ lap, run }: (typeof sides)[number]) {
  if (whole.value) return run && formatClock(durationOf(run), false);
  return lap && formatLap(lap.end - lap.start);
}

const comparable = computed(() => sides.every((side) => side.ready));
const laps = computed(() => {
  const [a, b] = sides.map((side) => side.data);
  return a && b ? ([a, b] as const) : undefined;
});

/** Distance takes two runs where the car moved. Whole runs start at no common place: by time. */
const canDistance = computed(() => sides.every((side) => side.distance !== undefined));
const picked = ref<Axis>();
const axis = computed({
  get: () =>
    canDistance.value ? (picked.value ?? (whole.value ? "time" : "distance")) : ("time" as const),
  set: (next) => {
    picked.value = next;
  },
});
/** Laps take two cars that moved, and a start line: it is set on a track that has none. */
const unlined = computed(() =>
  canDistance.value ? sides.find((side) => side.unlined) : undefined,
);

/** Metres or seconds into the lap that the charts show, until other laps are picked. */
const zoomed = ref<Range | null>(null);
const chartView = provideChartView(
  zoomed,
  () => (laps.value ? [0, axisEnd(axis.value, [...laps.value])] : [0, 0]),
  0.02,
);
watch([axis, () => laps.value?.map((side) => side.lap)], () => chartView.show(null));
/** The last laps shown stay on screen while the next ones load. */
const aligned = computed<Aligned | undefined>((previous) => {
  if (!comparable.value) return undefined;
  if (!laps.value) return previous;
  return align(axis.value, [...laps.value], points.value, chartView.shown.value);
});

/** The two laps compared, or none while whole runs are. */
const lapPair = computed((): [Lap, Lap] | undefined =>
  !whole.value && first.lap && second.lap ? [first.lap, second.lap] : undefined,
);
const runSizes = computed(() =>
  sides.map(({ run, distance }) => ({ seconds: run ? durationOf(run) : 0, metres: distance })),
);

const { copy, copied } = useClipboard();
const { location } = window;
</script>

<template>
  <UiPage :title :parents="[{ label: 'Runs', to: '/runs' }]">
    <template v-if="comparable" #actions>
      <template v-if="canDistance">
        <span class="text-faint">Align by</span>
        <UiSegmented
          v-model="axis"
          label="Align by"
          :options="[
            { label: 'Distance', value: 'distance' },
            { label: 'Time', value: 'time' },
          ]"
        />
      </template>
      <UiButton @click="copy(location.href)">
        <Check v-if="copied" /><Link v-else />{{ copied ? "Copied" : "Copy link" }}
      </UiButton>
    </template>

    <p v-if="first.linesFailure" role="alert" class="text-crit">{{ first.linesFailure }}</p>
    <section class="grid grid-cols-1 border-y border-line @4xl:grid-cols-2">
      <CompareRun
        v-for="(side, index) in sides"
        :key="index"
        :class="index === 0 ? '@4xl:pr-6' : 'border-line @max-4xl:border-t @4xl:border-l @4xl:pl-6'"
        :color="index === 0 ? 'fg' : 'muted'"
        :runs="options"
        :run="side.run"
        :laps="whole ? [] : side.laps"
        :number="whole ? undefined : side.number"
        :time="timeOf(side)"
        :problem="side.problem"
        @run="change(index, $event)"
        @lap="change(index, side.id, $event)"
      />
    </section>

    <section v-if="comparable" class="grid grid-cols-1 gap-12 @5xl:grid-cols-5 @5xl:items-start">
      <div ref="charts" class="grid min-w-0 grid-cols-1 gap-4 @5xl:col-span-3">
        <p v-if="whole && (first.distance ?? second.distance) !== undefined" class="text-muted">
          Each run from when its car starts moving
        </p>
        <CompareCharts v-if="aligned" :aligned :signals="shown" :labels :axis />
        <p v-else class="text-faint">Loading…</p>
      </div>
      <!-- On a narrow screen, the map that leads to laps comes before the charts. -->
      <div
        class="@container grid grid-cols-1 gap-10 @5xl:col-span-2"
        :class="{ '@max-5xl:order-first': unlined }"
      >
        <UiSection v-if="unlined?.unlined" title="Compare laps">
          <p class="text-faint">Click the track where a lap starts</p>
          <div class="max-w-160"><TrackMap :track="unlined.unlined" @place="unlined.place" /></div>
        </UiSection>
        <UiSection title="Results">
          <CompareResults
            v-if="whole || lapPair"
            :laps="lapPair"
            :runs="runSizes"
            :stats="[first.stats, second.stats]"
            :signals="shown"
            :labels
          />
        </UiSection>
        <UiSection title="Signals">
          <div class="grid grid-cols-1 gap-0.5 @md:grid-cols-2">
            <template v-for="[node, list] in groups" :key="node">
              <UiSignalToggle
                v-for="signal in list"
                :key="signal.name"
                :model-value="shownNames.includes(signal.name)"
                :color="signal.color"
                :name="signal.label"
                :unit="signal.unit"
                @update:model-value="show(signal.name, $event)"
              />
            </template>
          </div>
        </UiSection>
      </div>
    </section>
    <p v-else-if="!first.id || !second.id" class="text-faint">Pick two runs to compare</p>
    <p v-else-if="!first.problem && !second.problem" class="text-faint">Loading…</p>
  </UiPage>
</template>
