<script setup lang="ts">
import { durationOf } from "../run/run.ts";
import UiLoading from "../ui/UiLoading.vue";
import UiSection from "../ui/UiSection.vue";
import CarNodes from "./CarNodes.vue";
import CarProblems from "./CarProblems.vue";
import { useRunHealth } from "./health.ts";

/** How the car did during a run: what failed, and its nodes. */
const { runId } = defineProps<{ runId: number | string }>();

const { data: report, error, refetch } = useRunHealth(() => runId);
</script>

<template>
  <UiLoading v-if="error || !report" what="the car's health" :error @retry="refetch()" />
  <p v-else-if="report.firmware === 'none'" class="text-muted">
    The car sent no health data during this run
  </p>
  <p v-else-if="report.firmware === 'older'" class="text-muted">
    No health data: this run was recorded with an older firmware
  </p>
  <div v-else class="grid grid-cols-1 gap-10">
    <UiSection title="Problems">
      <p v-if="report.problems.length === 0" class="text-muted">No problem reported</p>
      <CarProblems v-else :run-id="report.run.id" :problems="report.problems" />
    </UiSection>
    <UiSection title="Nodes">
      <CarNodes :nodes="report.nodes" :duration="durationOf(report.run)" />
    </UiSection>
  </div>
</template>
