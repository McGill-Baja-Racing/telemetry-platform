<script setup lang="ts">
import { ChartLine } from "@lucide/vue";
import { computed, ref } from "vue";
import { countOf, formatClock } from "../../format.ts";
import { signalLabel } from "../../signals.ts";
import { momentLink } from "../run/queries.ts";
import UiButton from "../ui/UiButton.vue";
import UiIssue from "../ui/UiIssue.vue";
import { howOften, nodeList, type Problem } from "./health.ts";

/**
 * What failed in a run, each with a link to its first moment on the run page. In a long list the
 * warnings wait behind a button.
 */
const { runId, problems } = defineProps<{ runId: number | string; problems: Problem[] }>();

const LONG = 5;
const all = ref(false);
const critical = computed(() => problems.filter(({ tone }) => tone === "crit"));
const warnings = computed(() =>
  critical.value.length && problems.length > LONG ? problems.length - critical.value.length : 0,
);
const shown = computed(() => (warnings.value && !all.value ? critical.value : problems));

function effectOf({ effect, signals }: Problem) {
  return signals.length ? `${effect} Affected: ${signals.map(signalLabel).join(", ")}.` : effect;
}
</script>

<template>
  <div class="grid grid-cols-1 gap-2">
    <ul class="grid grid-cols-1">
      <li
        v-for="problem in shown"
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
              :aria-label="`Show ${problem.title} on the run at ${formatClock(problem.from, false)}`"
            >
              <ChartLine />{{ formatClock(problem.from, false) }}
            </UiButton>
            <small class="num text-sm text-faint">{{ howOften(problem) }}</small>
          </div>
        </UiIssue>
      </li>
    </ul>
    <UiButton
      v-if="warnings"
      variant="quiet"
      class="ml-3.5 justify-self-start"
      @click="all = !all"
    >
      {{ all ? "Hide" : "Show" }} {{ countOf(warnings, "warning") }}
    </UiButton>
  </div>
</template>
