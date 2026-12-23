<script setup lang="ts">
import { formatClock } from "../../format.ts";
import { nodeLabel } from "../../signals.ts";
import UiStatus from "../ui/UiStatus.vue";
import { NODE_STATES, type NodeHealth } from "./health.ts";

/**
 * Each node's worst state in a run, and a bar of its state over the run's `duration` in seconds: a
 * gap is a time it said nothing.
 */
const { nodes, duration } = defineProps<{ nodes: NodeHealth[]; duration: number }>();

/** Only what went wrong has a colour. */
const colors = { ok: "bg-fg/20", warning: "bg-warn", failing: "bg-crit", dead: "bg-crit" };
const share = (seconds: number) => `${(100 * seconds) / Math.max(duration, 1)}%`;
const span = (from: number, to: number) =>
  `${formatClock(from, false)} to ${formatClock(to, false)}`;
</script>

<template>
  <ul class="grid grid-cols-1">
    <li
      v-for="node in nodes"
      :key="node.node"
      class="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3"
    >
      <b class="w-36 truncate font-semibold">{{ nodeLabel(node.node) }}</b>
      <UiStatus :tone="NODE_STATES[node.state].tone" class="w-36">
        {{ NODE_STATES[node.state].word }}
      </UiStatus>
      <div class="relative h-2 min-w-48 flex-1 overflow-hidden rounded-xs bg-hover">
        <i
          v-for="segment in node.timeline"
          :key="segment.from"
          class="absolute inset-y-0 min-w-0.5"
          :class="colors[segment.level]"
          :style="{ left: share(segment.from), width: share(segment.to - segment.from) }"
          :title="`${NODE_STATES[segment.level].word}, ${span(segment.from, segment.to)}`"
        />
      </div>
    </li>
  </ul>
</template>
