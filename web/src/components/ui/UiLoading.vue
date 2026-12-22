<script setup lang="ts">
import { errorText } from "../../api.ts";
import UiButton from "./UiButton.vue";
import UiIssue from "./UiIssue.vue";

/** Shown until `what`, such as "the runs", is loaded: that it loads, or why it could not. */
const { what, error } = defineProps<{ what: string; error: Error | null }>();
const emit = defineEmits<{ retry: [] }>();
</script>

<template>
  <UiIssue v-if="error" tone="crit" :title="`Could not load ${what}`" :effect="errorText(error)">
    <UiButton size="sm" @click="emit('retry')">Try again</UiButton>
  </UiIssue>
  <p v-else class="text-faint">Loading {{ what }}…</p>
</template>
