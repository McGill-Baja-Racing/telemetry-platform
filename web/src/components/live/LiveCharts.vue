<script setup lang="ts">
import { Square } from "@lucide/vue";
import { onKeyStroke, useLocalStorage } from "@vueuse/core";
import { computed, ref, watch } from "vue";
import { useFailure } from "../../api.ts";
import { formatValue } from "../../format.ts";
import { allOf, chartableSignals, chartsOf, pickedOf } from "../../signals.ts";
import { lastValue } from "../chart/gaps.ts";
import LineChart from "../chart/LineChart.vue";
import { provideChartView } from "../chart/useChartView.ts";
import RunChartOptions from "../run/RunChartOptions.vue";
import { removeSignals, setChart, useRunViews } from "../run/views.ts";
import { useCar, useStop } from "../shell/car.ts";
import UiButton from "../ui/UiButton.vue";
import UiFigures from "../ui/UiFigures.vue";
import UiPage from "../ui/UiPage.vue";
import UiStatus from "../ui/UiStatus.vue";
import LapFigures from "./LapFigures.vue";
import LiveControls from "./LiveControls.vue";
import LiveMap from "./LiveMap.vue";
import { useLiveSignals } from "./liveSignals.ts";
import { liveSamples } from "./rows.ts";
import { useLiveRows } from "./useLiveRows.ts";

/**
 * The Live page while the car records: the signals of a team's view as the car sends them. They run
 * on while the connection is lost.
 */
const { car, state } = useCar();

const history = useLocalStorage("live-history", "30");
const rate = useLocalStorage("live-rate", "10");
const { rows, paused, lost, place, track, silentSeconds } = useLiveRows(() => rate.value);

const { data: known, error } = useLiveSignals();
const groups = computed(() => chartableSignals(known.value ?? []));
const { view } = useRunViews();
const shown = computed(() => pickedOf(allOf(groups.value), view.value.signals));

const { show } = provideChartView(ref(null), () => [-Number(history.value), 0], 0.5);
watch(history, () => show(null));

const laps = computed(() => rows.value.at(-1)?.laps);
const samples = computed(() =>
  liveSamples(
    rows.value,
    Number(history.value),
    shown.value.map(({ name }) => name),
  ),
);
/** Without a value, uPlot leaves out the y axis, and cuts the first time on the x axis. */
const NO_VALUES: [number, number] = [0, 1];
const charts = computed(() =>
  chartsOf(shown.value, samples.value.values).map((chart) => {
    const settings = view.value.charts[chart.title] ?? {};
    const empty = chart.series.every(({ values }) => values.every((value) => value === null));
    return { ...chart, settings, yRange: empty ? NO_VALUES : settings.y };
  }),
);

const figures = computed(() =>
  view.value.signals
    .flatMap((name) => shown.value.find((signal) => signal.name === name) ?? [])
    .slice(0, 4)
    .map(({ name, label, unit, digits }) => {
      const { time, values } = samples.value;
      const numbers = values[name].filter((value) => value !== null);
      return {
        label,
        unit,
        value: formatValue(lastValue(time, values[name], time.length - 1), digits),
        hint: `Max ${formatValue(numbers.length ? Math.max(...numbers) : null, digits)} in ${history.value} s`,
      };
    }),
);

const stop = useStop();
const failure = useFailure(stop.error, error);
const notice = computed(() => {
  if (state.value === "reconnecting" || lost.value) return "Reconnecting";
  return car.value?.liveProblem;
});

const stale = computed(() => Boolean(notice.value) && !paused.value);

onKeyStroke(" ", (event) => {
  if (event.target !== document.body) return;
  event.preventDefault();
  paused.value = !paused.value;
});
</script>

<template>
  <UiPage title="Live" fill>
    <template #title>
      <!-- It takes what the controls leave: a notice then wraps before it pushes them down. Where they
           leave nothing, it goes on one line under the title, out of the flow. -->
      <div class="relative flex flex-1 items-center gap-3">
        <h1>Live</h1>
        <div class="-my-0.5 max-w-32 text-sm leading-4 sm:max-w-40 lg:@max-4xl:absolute lg:@max-4xl:top-full lg:@max-4xl:w-max lg:@max-4xl:max-w-none">
          <p v-if="failure" role="alert" class="text-crit">{{ failure }}</p>
          <UiStatus v-else-if="notice" tone="warn" role="status" class="whitespace-normal!">{{ notice }}</UiStatus>
        </div>
      </div>
    </template>
    <template #actions>
      <LiveControls v-model:history="history" v-model:rate="rate" v-model:paused="paused" :groups class="max-lg:hidden" />
      <UiButton class="lg:hidden" :disabled="state !== 'recording'" @click="stop.mutate()">
        <Square />{{ state === "stopping" ? "Stopping" : "Stop recording" }}
      </UiButton>
    </template>

    <LiveControls v-model:history="history" v-model:rate="rate" v-model:paused="paused" :groups class="lg:hidden max-sm:order-2" />
    <LapFigures v-if="laps" :laps class="max-sm:order-1 md:auto-cols-fr" :class="{ 'opacity-70': lost && !paused }" />
    <UiFigures v-if="figures.length" :items="figures" class="max-sm:order-1 md:auto-cols-fr" :class="{ 'opacity-70': stale }" />
    <div
      class="grid grid-cols-1 gap-x-8 gap-y-5 max-sm:contents @2xl:grid-cols-2 lg:flex-1 lg:auto-rows-fr"
      :class="{ '@4xl:grid-cols-3': charts.length + (place ? 1 : 0) > 4 }"
    >
      <!-- Out of the flow, or the map and the charts would keep their row from getting smaller. -->
      <div v-if="place" class="relative h-64 sm:h-52 lg:h-auto lg:min-h-44">
        <LiveMap
          class="absolute inset-0"
          :place
          :track
          :silent-seconds="silentSeconds"
          :start-line="laps?.line"
          :speed="!shown.some(({ name }) => name === 'gps_speed')"
        />
      </div>
      <div
        v-for="chart in charts"
        :key="chart.title"
        class="relative h-52 max-sm:order-2 lg:h-auto lg:min-h-44"
        :class="{ 'opacity-70': stale }"
      >
        <LineChart
          class="absolute! inset-0"
          axis="ago"
          fill
          sync="live"
          :title="chart.title"
          :unit="chart.unit"
          :digits="chart.digits"
          :time="samples.time"
          :series="chart.series"
          :y-range="chart.yRange"
          :smoothing="chart.settings.smoothing"
        >
          <template #options>
            <RunChartOptions
              :model-value="chart.settings"
              :series="chart.series"
              time-only
              @update:model-value="setChart(view, chart.title, $event)"
              @remove="removeSignals(view, chart.names)"
            />
          </template>
        </LineChart>
      </div>
      <p v-if="known && charts.length === 0" class="text-faint max-sm:order-2">Pick signals to chart</p>
    </div>
  </UiPage>
</template>
