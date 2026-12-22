<script setup lang="ts">
import { computed } from "vue";
import { nodeLabel, signalLabel } from "../../signals.ts";
import { useCar } from "../shell/car.ts";
import type { Column, Tone } from "../ui/types.ts";
import UiIssue from "../ui/UiIssue.vue";
import UiKeyValues from "../ui/UiKeyValues.vue";
import UiSection from "../ui/UiSection.vue";
import UiStatus from "../ui/UiStatus.vue";
import UiTable from "../ui/UiTable.vue";
import CardLogs from "./CardLogs.vue";
import { useLiveSignals } from "./liveSignals.ts";
import { problemOf } from "./problem.ts";

/** What the car says of itself right now. It shows nothing on a server without a car. */
const { car, hasCar, state } = useCar();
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
  if (status?.logger !== "running") return [];
  const sent = Map.groupBy(signals.value ?? [], ({ node }) => node);
  const row = (name: string, reported: string) => ({
    name: nodeLabel(name),
    state: states[reported] ?? { tone: "off", word: reported },
    sends: (sent.get(name) ?? []).map((signal) => signalLabel(signal.name)).join(", "),
  });
  const known = [...sent.keys()];
  const byNumber = Object.entries(status.nodes).map(([id, reported]) =>
    row(known.find((name) => name.endsWith(`_node_${id}`)) ?? `Node ${id}`, reported),
  );
  return [...byNumber, row("aim_evo4s", status.aim)];
});
const columns: Column[] = [
  { key: "name", label: "Node" },
  { key: "sends", label: "Sends", fill: true, optional: true },
  { key: "state", label: "State" },
];

const counters = computed(() => {
  const status = car.value?.status;
  if (!status) return [];
  const { canErrors, canDrops, logDrops } = status;
  return [
    { label: "Receive errors", value: canErrors?.receive },
    { label: "Transmit errors", value: canErrors?.transmit },
    { label: "Messages lost", value: canDrops },
    { label: "Samples not saved", value: logDrops },
  ].map(({ label, value }) => ({ label, value: value?.toLocaleString() ?? "–" }));
});
</script>

<template>
  <UiSection v-if="hasCar" title="Right now">
    <p v-if="state === 'offline'" class="text-muted">The car does not answer</p>
    <div v-else class="grid grid-cols-1 gap-8">
      <ul v-if="car?.problems.length" class="grid grid-cols-1">
        <li v-for="line in car.problems" :key="line" class="border-t border-line">
          <UiIssue v-bind="problemOf(line)" />
        </li>
      </ul>
      <div class="grid grid-cols-1 gap-10 @4xl:grid-cols-3">
        <UiTable v-if="nodes.length" class="@4xl:col-span-2" :columns :rows="nodes" :row-key="(node) => node.name">
          <template #cell-state="{ row }">
            <UiStatus :tone="row.state.tone">{{ row.state.word }}</UiStatus>
          </template>
        </UiTable>
        <p v-else class="text-muted @4xl:col-span-2">The nodes are checked while the car records</p>
        <div v-if="counters.length" class="grid grid-cols-1 content-start gap-1">
          <h3>CAN bus</h3>
          <UiKeyValues :items="counters" />
        </div>
      </div>
      <div class="grid grid-cols-1 gap-2">
        <h3>Logs on the SD card</h3>
        <CardLogs />
      </div>
    </div>
  </UiSection>
</template>
