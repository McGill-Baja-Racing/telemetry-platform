<script setup lang="ts">
import { useIntersectionObserver } from "@vueuse/core";
import { useTemplateRef } from "vue";
import { ROWS_AT_ONCE } from "./table.ts";

/**
 * Goes last in a `relative` list, inside what scrolls, that draws only the first rows of its
 * `total`, and raises how many as their end comes within a screen: 3,000 runs drawn at once froze
 * the page for 4 seconds.
 */
const { total } = defineProps<{ total: number }>();
const drawn = defineModel<number>({ required: true });

const end = useTemplateRef("end");
useIntersectionObserver(end, ([entry]) => {
  if (entry.isIntersecting) drawn.value += ROWS_AT_ONCE;
});
</script>

<template>
  <!-- A new element each time: one that stays in view is only observed once. -->
  <div v-if="drawn < total" :key="drawn" ref="end" aria-hidden="true" class="pointer-events-none absolute inset-x-0 bottom-0 h-screen" />
</template>
