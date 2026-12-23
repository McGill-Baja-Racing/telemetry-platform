<script setup lang="ts">
import { ChartLine, ChevronLeft, ChevronRight } from "@lucide/vue";
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import CarProblems from "../components/car/CarProblems.vue";
import { NODE_STATES, useCarRuns, useRunHealth, useStreaks } from "../components/car/health.ts";
import NodeGrid from "../components/car/NodeGrid.vue";
import CardLogs from "../components/live/CardLogs.vue";
import CarNow from "../components/live/CarNow.vue";
import { durationOf, RUN_SEARCH, runOptions } from "../components/run/run.ts";
import { useCar } from "../components/shell/car.ts";
import UiButton from "../components/ui/UiButton.vue";
import UiFigures from "../components/ui/UiFigures.vue";
import UiIconButton from "../components/ui/UiIconButton.vue";
import UiLoading from "../components/ui/UiLoading.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiSection from "../components/ui/UiSection.vue";
import UiSelect from "../components/ui/UiSelect.vue";
import { useCars } from "../composables/useCars.ts";
import { formatClock } from "../format.ts";
import { nodeLabel } from "../signals.ts";

const { hasCar, state } = useCar();
const route = useRoute("/car");
const router = useRouter();
const { data, error, refetch } = useCarRuns();
const { isShown } = useCars();
/** The run of the address too, whatever its car. */
const runs = computed(() =>
  (data.value ?? []).filter((run) => isShown(run) || run.id === Number(route.query.run)),
);

/** `?run=12` in the address picks a run, else the latest. */
const index = computed(() =>
  Math.max(
    runs.value.findIndex(({ id }) => id === Number(route.query.run)),
    0,
  ),
);
const run = computed(() => runs.value[index.value]);
const picked = computed({
  get: () => String(run.value?.id),
  set: (id) => router.replace({ query: { run: id } }),
});
const step = (by: number) => {
  picked.value = String(runs.value[index.value + by].id);
};
const options = computed(() => runOptions(runs.value));

const { data: report, error: reportError, refetch: readAgain } = useRunHealth(() => run.value?.id);
const { data: streaks } = useStreaks(() => run.value?.id);

const figures = computed(() => {
  const { nodes = [], problems = [] } = report.value ?? {};
  const heard = nodes.filter(({ state }) => state !== "offline").length;
  return [
    { label: "Nodes heard", value: `${heard} of ${nodes.length}` },
    { label: "Problems", value: String(problems.length) },
    { label: "Duration", value: formatClock(durationOf(run.value), false) },
  ];
});
const nodes = computed(() =>
  (report.value?.nodes ?? []).map(({ node, state }) => {
    const count = streaks.value?.find((each) => each.node === node)?.runs ?? 1;
    const lasting = state !== "ok" && count > 1;
    return {
      name: nodeLabel(node),
      ...NODE_STATES[state],
      detail: lasting ? `${count}${count === 10 ? " or more" : ""} runs in a row` : undefined,
    };
  }),
);
</script>

<template>
  <UiPage title="Car">
    <CarNow />

    <UiLoading v-if="error || !data" what="the runs" :error @retry="refetch()" />
    <p v-else-if="!run" class="text-faint">No run with health data yet</p>
    <template v-else>
      <div class="grid grid-cols-1 gap-5">
        <div class="flex items-center gap-1">
          <UiSelect v-model="picked" :options label="Run" :search-by="RUN_SEARCH" class="mr-1 min-w-0" />
          <UiIconButton label="Earlier run" :disabled="index === runs.length - 1" @click="step(1)"><ChevronLeft /></UiIconButton>
          <UiIconButton label="Later run" :disabled="index === 0" @click="step(-1)"><ChevronRight /></UiIconButton>
        </div>
        <UiFigures v-if="report" :items="figures" />
      </div>
      <UiLoading v-if="reportError || !report" what="the car's health" :error="reportError" @retry="readAgain()" />
      <template v-else>
        <UiSection title="Problems">
          <template #actions>
            <UiButton variant="quiet" :to="`/runs/${run.id}`"><ChartLine />Open run</UiButton>
          </template>
          <p v-if="report.problems.length === 0" class="text-muted">No problem reported during this run</p>
          <CarProblems v-else :run-id="report.run.id" :problems="report.problems" />
        </UiSection>
        <UiSection title="Nodes"><NodeGrid :nodes /></UiSection>
      </template>
    </template>
    <UiSection v-if="hasCar && state !== 'offline'" title="Logs on the SD card"><CardLogs /></UiSection>
  </UiPage>
</template>
