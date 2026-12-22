<script setup lang="ts">
import { ChartLine } from "@lucide/vue";
import { computed, useTemplateRef } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useCarRuns, useRunHealth } from "../components/car/health.ts";
import RunHealth from "../components/car/RunHealth.vue";
import CarNow from "../components/live/CarNow.vue";
import { durationOf, formatStarted } from "../components/run/run.ts";
import type { Column, Tone } from "../components/ui/types.ts";
import UiButton from "../components/ui/UiButton.vue";
import UiLoading from "../components/ui/UiLoading.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiSection from "../components/ui/UiSection.vue";
import UiStatus from "../components/ui/UiStatus.vue";
import UiTable from "../components/ui/UiTable.vue";
import { formatClock } from "../format.ts";

const route = useRoute("/car");
const router = useRouter();
const { data: runs, error, refetch } = useCarRuns();

/** `?run=12` in the address picks a run; else the latest whose health frames can be read. */
const picked = computed(() => {
  const latest = runs.value?.find((run) => run.firmware === "current") ?? runs.value?.[0];
  return Number(route.query.run) || latest?.id;
});
const { data: report } = useRunHealth(picked);

type Run = NonNullable<typeof runs.value>[number];

function health({ firmware, problems }: Run): { tone: Tone; word: string } {
  if (firmware === "none") return { tone: "off", word: "No health data" };
  if (firmware === "older") return { tone: "off", word: "Older firmware" };
  if (problems.length === 0) return { tone: "ok", word: "All fine" };
  const tone = problems.some((problem) => problem.tone === "crit") ? "crit" : "warn";
  return { tone, word: problems.length === 1 ? "1 problem" : `${problems.length} problems` };
}
const wrong = ({ problems }: Run) => [...new Set(problems.map((each) => each.title))].join(", ");

const columns: Column[] = [
  { key: "run", label: "Run", fill: true },
  { key: "health", label: "Health" },
];

const page = useTemplateRef("page");
/** Back to the top, where the picked run shows: on a phone the list is far below it. */
function pick(run: Run) {
  router.replace({ query: { run: String(run.id) } });
  page.value?.$el.scrollIntoView();
}
</script>

<template>
  <UiPage ref="page" title="Car">
    <CarNow />

    <UiLoading v-if="error || !runs" what="the runs" :error @retry="refetch()" />
    <p v-else-if="runs.length === 0" class="text-faint">No runs yet</p>

    <div v-else class="flex flex-col gap-10 @4xl:flex-row @4xl:items-start">
      <div class="grid min-w-0 flex-1 grid-cols-1 gap-10">
        <UiSection v-if="report" :title="formatStarted(report.run)">
          <template #actions>
            <UiButton variant="quiet" :to="`/runs/${report.run.id}`">
              <ChartLine />Open run
            </UiButton>
          </template>
          <p class="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-muted">
            <span class="max-w-full truncate font-mono text-xs">{{ report.run.name }}</span>
            <span class="num">{{ formatClock(durationOf(report.run), false) }}</span>
          </p>
        </UiSection>
        <RunHealth v-if="picked" :run-id="picked" />
      </div>

      <UiSection title="Latest runs" class="@4xl:w-88 @4xl:flex-none">
        <UiTable
          :columns
          :rows="runs"
          :row-key="(row) => row.id"
          :active="(row) => row.id === picked"
          @pick="pick"
        >
          <template #cell-run="{ row }">
            <button type="button" class="block w-full cursor-pointer text-left">
              <span class="num block truncate">{{ formatStarted(row) }}</span>
              <span v-if="row.problems.length" class="block truncate text-sm text-faint">
                {{ wrong(row) }}
              </span>
              <span v-else class="block truncate font-mono text-xs text-faint">{{ row.name }}</span>
            </button>
          </template>
          <template #cell-health="{ row }">
            <UiStatus :tone="health(row).tone">{{ health(row).word }}</UiStatus>
          </template>
        </UiTable>
      </UiSection>
    </div>
  </UiPage>
</template>
