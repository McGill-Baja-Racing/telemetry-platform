<script setup lang="ts">
import { errorText } from "../../api.ts";
import UiButton from "./UiButton.vue";
import UiIssue from "./UiIssue.vue";

const { what, error } = defineProps<{ what: string; error: Error | null }>();
const emit = defineEmits<{ retry: [] }>();
</script>

<template>
  <UiIssue v-if="error" tone="crit" :title="`Could not load ${what}`" :effect="errorText(error)">
    <UiButton size="sm" @click="emit('retry')">Try again</UiButton>
  </UiIssue>
  <p v-else class="text-faint">Loading {{ what }}…</p>
</template>
