<script setup lang="ts">
/**
 * A line of small values that wraps, such as when a run started and how long it is. One wider than
 * the line is cut. `crit` marks a value that is wrong.
 */
const { items } = defineProps<{
  items: { label: string; value: string; unit?: string; crit?: boolean }[];
}>();
</script>

<template>
  <dl class="flex flex-wrap gap-x-6 gap-y-1">
    <div v-for="item in items" :key="item.label" class="flex min-w-0 items-baseline gap-2">
      <dt class="text-sm text-faint">{{ item.label }}</dt>
      <dd class="num truncate font-medium" :class="{ 'text-crit': item.crit }">{{ item.value }} {{ item.unit }}</dd>
    </div>
  </dl>
</template>
