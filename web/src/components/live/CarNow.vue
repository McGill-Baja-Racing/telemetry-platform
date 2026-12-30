<script setup lang="ts">
import { computed } from "vue";
import { chartableSignals, nodeLabel } from "../../signals.ts";
import NodeGrid from "../car/NodeGrid.vue";
import { useCar } from "../shell/car.ts";
import type { Tone } from "../ui/types.ts";
import UiFacts from "../ui/UiFacts.vue";
import UiIssue from "../ui/UiIssue.vue";
import UiSection from "../ui/UiSection.vue";
import { useLiveSignals } from "./liveSignals.ts";
import { problemOf } from "./problem.ts";

const { car, state } = useCar();
const { data: signals } = useLiveSignals();

const states: Record<string, { tone: Tone; word: string }> = {
  active: { tone: "ok", word: "Sending" },
  receiving: { tone: "ok", word: "Sending" },
  waiting: { tone: "warn", word: "Waiting" },
  offline: { tone: "crit", word: "Offline" },
  stale: { tone: "crit", word: "Offline" },
  disabled: { tone: "off", word: "Disabled" },
};

/** The master reports the nodes by number, such as 5 for `engine_node_5`. */
const nodes = computed(() => {
  const status = car.value?.status;
  // Firmware 3.0 only watches the nodes while it records.
  if (!status || Object.values(status.nodes).includes("off")) return [];
  const sent = chartableSignals(signals.value ?? []);
  const known = (signals.value ?? []).map(({ node }) => node);
  const row = (node: string, reported: string) => ({
    name: nodeLabel(node),
    ...(states[reported] ?? { tone: "off", word: reported }),
    detail: [...new Set(sent.get(nodeLabel(node))?.map(({ chart }) => chart))].join(", "),
  });
  const byNumber = Object.entries(status.nodes).map(([id, reported]) =>
    row(known.find((name) => name.endsWith(`_node_${id}`)) ?? `Node ${id}`, reported),
  );
  return [...byNumber, row("aim_evo4s", status.aim)];
});

/** Without those that the nodes below already tell. */
const problems = computed(() => {
  const silent = nodes.value.filter(({ tone }) => tone === "crit").map(({ name }) => name);
  return (car.value?.problems ?? []).filter((line) => {
    const { title, effect } = problemOf(line);
    return effect !== "Not responding" || !silent.includes(title);
  });
});

const counters = computed(() => {
  const status = car.value?.status;
  if (!status) return [];
  const { canErrors, canDrops, logDrops } = status;
  return [
    { label: "CAN receive errors", value: canErrors?.receive },
    { label: "CAN transmit errors", value: canErrors?.transmit },
    { label: "CAN messages lost", value: canDrops },
    { label: "Readings not saved", value: logDrops },
  ].map(({ label, value }) => ({ label, value: value?.toLocaleString() ?? "–" }));
});
</script>

<template>
  <UiSection
    v-if="state !== 'offline' && (nodes.length || problems.length)"
    :title="state === 'reconnecting' ? 'When last heard' : 'Right now'"
  >
    <div class="grid grid-cols-1 gap-8">
      <ul v-if="problems.length" class="grid grid-cols-1">
        <li v-for="line in problems" :key="line" class="border-t border-line">
          <UiIssue v-bind="problemOf(line)" />
        </li>
      </ul>
      <template v-if="nodes.length">
        <UiFacts :items="counters" />
        <NodeGrid :nodes />
      </template>
    </div>
  </UiSection>
</template>
