<script setup lang="ts">
import { computed } from "vue";
import type { Tone } from "../ui/types.ts";
import UiStatus from "../ui/UiStatus.vue";

/** The car's nodes, the ones in trouble first and alone in having a lamp. */
const { nodes } = defineProps<{
  nodes: { name: string; tone: Tone; word: string; detail?: string }[];
}>();

const order: Tone[] = ["crit", "warn", "ok", "off"];
const sorted = computed(() =>
  nodes.toSorted((a, b) => order.indexOf(a.tone) - order.indexOf(b.tone)),
);
</script>

<template>
  <ul class="grid grid-cols-2 gap-x-6 @2xl:grid-cols-3 @4xl:grid-cols-4">
    <li v-for="node in sorted" :key="node.name" class="grid min-w-0 content-start gap-0.5 border-t border-line py-3">
      <b class="font-semibold text-pretty">{{ node.name }}</b>
      <span v-if="node.tone === 'ok'" class="text-sm text-muted">{{ node.word }}</span>
      <UiStatus v-else :tone="node.tone" class="text-sm">{{ node.word }}</UiStatus>
      <span v-if="node.detail" class="text-sm text-pretty text-faint">{{ node.detail }}</span>
    </li>
  </ul>
</template>
