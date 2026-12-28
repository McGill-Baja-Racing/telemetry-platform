<script setup lang="ts">
import { ChartLine, ChevronLeft, ChevronRight } from "@lucide/vue";
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import CarProblems from "../components/car/CarProblems.vue";
import { NODE_STATES, useCarRuns, useRunHealth, useStreaks } from "../components/car/health.ts";
import NodeGrid from "../components/car/NodeGrid.vue";
import CardLogs from "../components/live/CardLogs.vue";
import CarNow from "../components/live/CarNow.vue";
import { RUN_SEARCH, runOptions } from "../components/run/run.ts";
import { useCar } from "../components/shell/car.ts";
import UiButton from "../components/ui/UiButton.vue";
import UiIconButton from "../components/ui/UiIconButton.vue";
import UiLoading from "../components/ui/UiLoading.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiSection from "../components/ui/UiSection.vue";
import UiSelect from "../components/ui/UiSelect.vue";
import { useCars } from "../composables/useCars.ts";
import { nodeLabel } from "../signals.ts";

const { hasCar, state } = useCar();
const route = useRoute("/car");
const router = useRouter();
const { data, error, refetch } = useCarRuns();
const { isShown } = useCars();
const runs = computed(() =>
  (data.value ?? []).filter((run) => isShown(run) || run.id === Number(route.query.run)),
);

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
        <div class="-ml-2 flex items-center gap-1 pointer-coarse:-ml-3.5">
          <UiIconButton label="Earlier run" :disabled="index === runs.length - 1" @click="step(1)"><ChevronLeft /></UiIconButton>
          <UiIconButton label="Later run" :disabled="index === 0" @click="step(-1)"><ChevronRight /></UiIconButton>
          <UiSelect v-model="picked" :options label="Run" :search-by="RUN_SEARCH" class="min-w-0" />
        </div>
        <UiLoading v-if="reportError || !report" what="the car's health" :error="reportError" @retry="readAgain()" />
        <UiSection v-else title="Problems in this run">
          <template #actions>
            <UiButton variant="quiet" :to="`/runs/${run.id}`"><ChartLine />Open run</UiButton>
          </template>
          <p v-if="report.problems.length === 0" class="text-muted">No problem reported</p>
          <CarProblems v-else :run-id="report.run.id" :problems="report.problems" />
        </UiSection>
      </div>
      <UiSection v-if="report && !reportError" title="Nodes in this run"><NodeGrid :nodes /></UiSection>
    </template>
    <UiSection v-if="hasCar && state !== 'offline'" title="Logs on the SD card"><CardLogs /></UiSection>
  </UiPage>
</template>
