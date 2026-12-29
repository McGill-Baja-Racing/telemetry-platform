<script setup lang="ts">
const { value, unit } = defineProps<{ value: string; unit?: string }>();
</script>

<template>
  <span class="num whitespace-nowrap">
    {{ value }}<small v-if="unit" class="ml-1 text-xs font-normal tracking-normal text-faint font-stretch-100%">{{ unit }}</small>
  </span>
</template>
