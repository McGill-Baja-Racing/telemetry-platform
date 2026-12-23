<script setup lang="ts">
import type { Tone } from "./types.ts";
import UiStatus from "./UiStatus.vue";

/**
 * Something that needs attention: what is wrong and where, what it means for the data, its likely
 * cause, what to check, and an action in the default slot.
 */
const {
  tone = "warn",
  title,
  where,
  effect,
  cause,
  check,
} = defineProps<{
  tone?: Tone;
  title: string;
  where?: string;
  effect?: string;
  cause?: string;
  check?: string;
}>();
</script>

<template>
  <div class="flex items-start gap-3 py-3.5">
    <UiStatus :tone class="mt-1.75" />
    <div class="grid min-w-0 flex-1 gap-x-10 gap-y-0.75" :class="{ '@3xl:grid-cols-2': cause || check }">
      <div class="grid content-start gap-0.75">
        <b class="font-semibold">{{ title }}</b>
        <span v-if="where" class="text-pretty">{{ where }}</span>
        <span v-if="effect" class="text-muted">{{ effect }}</span>
      </div>
      <div v-if="cause || check" class="grid content-start gap-0.75 text-sm text-pretty">
        <span v-if="cause" class="text-faint">{{ cause }}</span>
        <span v-if="check">{{ check }}</span>
      </div>
    </div>
    <slot />
  </div>
</template>
