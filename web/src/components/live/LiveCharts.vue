<script setup lang="ts">
import { Pause, Play, Square } from "@lucide/vue";
import { onKeyStroke, useLocalStorage } from "@vueuse/core";
import { computed, ref, watch } from "vue";
import { useFailure } from "../../api.ts";
import { formatValue } from "../../format.ts";
import { chartableSignals, chartsOf } from "../../signals.ts";
import { lastValue } from "../chart/gaps.ts";
import LineChart from "../chart/LineChart.vue";
import { provideChartView } from "../chart/useChartView.ts";
import RunChartOptions from "../run/RunChartOptions.vue";
import { useRunViews, viewNames } from "../run/views.ts";
import { useCar, useStop } from "../shell/car.ts";
import type { MenuItem } from "../ui/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiFigures from "../ui/UiFigures.vue";
import UiMenu from "../ui/UiMenu.vue";
import UiPickerButton from "../ui/UiPickerButton.vue";
import UiSegmented from "../ui/UiSegmented.vue";
import UiSelect from "../ui/UiSelect.vue";
import LapFigures from "./LapFigures.vue";
import { useLiveSignals } from "./liveSignals.ts";
import { liveSamples } from "./rows.ts";
import { useLiveRows } from "./useLiveRows.ts";

/** The signals of a team's view as the car sends them. They run on while the connection is lost. */
const { car, state } = useCar();

const history = useLocalStorage("live-history", "30");
const rate = useLocalStorage("live-rate", "10");
const seconds = (value: string) => ({ label: `${value} s`, value });
const hertz = (value: string) => ({ label: `${value} Hz`, value });
const { rows, paused, lost } = useLiveRows(() => rate.value);

const { data: known, error } = useLiveSignals();
const signals = computed(() => [...chartableSignals(known.value ?? []).values()].flat());
const { name: viewName, view } = useRunViews();
const views = viewNames.map((name) => ({ label: name, value: name }));
const shown = computed(() => signals.value.filter(({ name }) => view.value.signals.includes(name)));

const menu = computed(() =>
  signals.value.flatMap((signal, index): MenuItem[] => {
    const checked = view.value.signals.includes(signal.name);
    const select = (event: Event) => {
      event.preventDefault();
      const others = view.value.signals.filter((name) => name !== signal.name);
      view.value.signals = checked ? others : [...others, signal.name];
    };
    const item = { label: signal.label, checked, select };
    const starts = index > 0 && signals.value[index - 1].node !== signal.node;
    return starts ? ["separator", item] : [item];
  }),
);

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

/** The first signals of the view, in the order they were picked. */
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
        hint: `Max ${formatValue(numbers.length ? Math.max(...numbers) : null, digits)}`,
      };
    }),
);

const stop = useStop();
const failure = useFailure(stop.error, error);
const notice = computed(() => {
  if (state.value === "reconnecting" || lost.value) return "Reconnecting to the car";
  return car.value?.liveProblem;
});

const stale = computed(() => Boolean(notice.value) && !paused.value);

/** Not when it presses the button or opens the list that has the focus. */
onKeyStroke(" ", (event) => {
  if (event.target !== document.body) return;
  event.preventDefault();
  paused.value = !paused.value;
});
</script>

<template>
  <div class="flex flex-wrap items-center gap-2.5">
    <UiSelect v-model="viewName" label="View" :options="views" />
    <UiMenu :items="menu" align="start">
      <UiPickerButton label="Signals"><span class="num">{{ shown.length }}</span></UiPickerButton>
    </UiMenu>
    <p v-if="failure ?? notice" role="status" class="text-sm" :class="failure ? 'text-crit' : 'text-warn'">
      {{ failure ?? notice }}
    </p>
    <div class="flex flex-wrap items-center gap-2.5 sm:ml-auto">
      <UiSegmented v-model="history" label="History" :options="['10', '30', '60', '120'].map(seconds)" />
      <UiSelect v-model="rate" label="Rate" :options="['1', '5', '10', '20'].map(hertz)" />
      <UiButton shortcut="Space" @click="paused = !paused">
        <component :is="paused ? Play : Pause" />{{ paused ? "Resume" : "Pause" }}
      </UiButton>
    </div>
  </div>

  <LapFigures v-if="laps" :laps class="md:auto-cols-fr" :class="{ 'opacity-45': lost && !paused }" />
  <UiFigures v-if="figures.length" :items="figures" :class="{ 'opacity-45': stale }" />
  <div
    class="grid grid-cols-1 gap-x-8 gap-y-5 @2xl:grid-cols-2 lg:flex-1 lg:auto-rows-fr"
    :class="{ '@4xl:grid-cols-3': charts.length > 4, 'opacity-45': stale }"
  >
    <!-- Out of the flow, or a chart would keep its row from getting smaller. -->
    <div v-for="chart in charts" :key="chart.title" class="relative h-52 lg:h-auto lg:min-h-36">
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
            @update:model-value="view.charts[chart.title] = $event"
            @remove="view.signals = view.signals.filter((name) => !chart.names.includes(name))"
          />
        </template>
      </LineChart>
    </div>
    <p v-if="known && charts.length === 0" class="text-faint">Pick signals to chart</p>
  </div>

  <UiButton
    v-if="state !== 'reconnecting'"
    size="lg"
    class="sticky bottom-3 bg-screen lg:hidden"
    :disabled="state === 'stopping'"
    @click="stop.mutate()"
  >
    <Square />{{ state === "stopping" ? "Stopping" : "Stop recording" }}
  </UiButton>
</template>
