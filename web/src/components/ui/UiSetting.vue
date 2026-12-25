<script setup lang="ts" generic="T extends string">
import type { Option } from "./types.ts";
import UiSegmented from "./UiSegmented.vue";

/** A row of settings: its label on the left, the choice between its options on the right. */
const { label, options } = defineProps<{ label: string; options: readonly Option<T>[] }>();
const model = defineModel<T>({ required: true });
</script>

<template>
  <div class="flex items-center justify-between gap-4">
    <span class="text-muted">{{ label }}</span>
    <UiSegmented v-model="model" :label :options />
  </div>
</template>
