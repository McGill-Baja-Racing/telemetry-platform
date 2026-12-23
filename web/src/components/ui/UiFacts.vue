<script setup lang="ts">
/** A line of small values that wraps, such as when a run started and how long it is. */
const { items } = defineProps<{ items: { label: string; value: string; unit?: string }[] }>();
</script>

<template>
  <dl class="flex flex-wrap gap-x-6 gap-y-1">
    <div v-for="item in items" :key="item.label" class="flex items-baseline gap-2">
      <dt class="text-sm text-faint">{{ item.label }}</dt>
      <dd class="num font-medium whitespace-nowrap">{{ item.value }} {{ item.unit }}</dd>
    </div>
  </dl>
</template>
