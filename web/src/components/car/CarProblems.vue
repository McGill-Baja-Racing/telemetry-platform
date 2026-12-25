<script setup lang="ts">
import { ChartLine } from "@lucide/vue";
import { formatClock } from "../../format.ts";
import { signalLabel } from "../../signals.ts";
import { momentLink } from "../run/queries.ts";
import UiButton from "../ui/UiButton.vue";
import UiIssue from "../ui/UiIssue.vue";
import { howOften, nodeList, type Problem } from "./health.ts";

/** What failed in a run, each with a link to its first moment on the run page: `show` when followed. */
const { runId, problems } = defineProps<{ runId: number | string; problems: Problem[] }>();
const emit = defineEmits<{ show: [] }>();

function effectOf({ effect, signals }: Problem) {
  return signals.length ? `${effect} Affected: ${signals.map(signalLabel).join(", ")}.` : effect;
}
</script>

<template>
  <ul class="grid grid-cols-1">
    <li
      v-for="problem in problems"
      :key="`${problem.code} ${problem.title} ${problem.cause} ${problem.check}`"
      class="border-t border-line"
    >
      <UiIssue
        :tone="problem.tone"
        :title="problem.title"
        :where="nodeList(problem.nodes)"
        :effect="effectOf(problem)"
        :cause="problem.cause"
        :check="problem.check"
      >
        <div class="grid flex-none justify-items-end gap-1 text-right @3xl:w-26">
          <UiButton
            v-if="problem.from !== null && problem.to !== null"
            size="sm"
            :to="momentLink({ run: runId, from: problem.from, to: Math.min(problem.to, problem.from + 55) })"
            @click="emit('show')"
            :aria-label="`Show ${problem.title} on the run at ${formatClock(problem.from, false)}`"
          >
            <ChartLine />{{ formatClock(problem.from, false) }}
          </UiButton>
          <small class="num text-sm text-faint">{{ howOften(problem) }}</small>
        </div>
      </UiIssue>
    </li>
  </ul>
</template>
