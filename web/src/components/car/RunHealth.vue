<script setup lang="ts">
import { durationOf } from "../run/run.ts";
import UiLoading from "../ui/UiLoading.vue";
import UiSection from "../ui/UiSection.vue";
import CarNodes from "./CarNodes.vue";
import CarProblems from "./CarProblems.vue";
import { useRunHealth } from "./health.ts";

/** How the car did during a run: its nodes, and what failed. `show` comes when a problem's link is followed. */
const { runId } = defineProps<{ runId: number | string }>();
const emit = defineEmits<{ show: [] }>();

const { data: report, error, refetch } = useRunHealth(() => runId);
</script>

<template>
  <UiLoading v-if="error || !report" what="the car's health" :error @retry="refetch()" />
  <p v-else-if="report.firmware === 'none'" class="text-muted">
    This run has no health data: its log holds no health frame from the car.
  </p>
  <p v-else-if="report.firmware === 'older'" class="text-muted">
    This run was recorded with an older firmware, whose health frames are not decoded.
  </p>
  <div v-else class="grid grid-cols-1 gap-10">
    <UiSection title="Nodes">
      <CarNodes :nodes="report.nodes" :duration="durationOf(report.run)" />
    </UiSection>
    <UiSection title="Problems">
      <p v-if="report.problems.length === 0" class="text-muted">No problem reported during this run.</p>
      <CarProblems v-else :run-id="report.run.id" :problems="report.problems" @show="emit('show')" />
    </UiSection>
  </div>
</template>
