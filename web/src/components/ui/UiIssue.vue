<script setup lang="ts">
import type { Tone } from "./types.ts";
import UiStatus from "./UiStatus.vue";

const {
  tone = "warn",
  title,
  often,
  where,
  effect,
  check,
} = defineProps<{
  tone?: Tone;
  title: string;
  often?: string;
  where?: string;
  effect?: string;
  check?: string;
}>();
</script>

<template>
  <div class="flex items-start gap-3 py-3.5">
    <UiStatus :tone class="mt-1.75" />
    <div class="grid min-w-0 flex-1 gap-x-10 text-pretty" :class="where ? 'gap-y-2 @3xl:grid-cols-2' : 'gap-y-0.75'">
      <div class="grid content-start gap-0.75">
        <span class="text-muted"><b class="font-semibold text-fg">{{ title }}</b> {{ often }}</span>
        <span v-if="where">{{ where }}</span>
      </div>
      <div v-if="check || effect" class="grid content-start gap-0.75">
        <span v-if="check">{{ check }}</span>
        <span v-if="effect" class="text-muted">{{ effect }}</span>
      </div>
    </div>
    <slot />
  </div>
</template>
