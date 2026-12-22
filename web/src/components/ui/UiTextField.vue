<script setup lang="ts">
import { inject } from "vue";
import { fieldId } from "./field.ts";

/**
 * A text input, with an optional icon in the default slot. Give it a `label` when no UiFormRow
 * names it.
 */
const { label, placeholder, type = "text" } = defineProps<{
  label?: string;
  placeholder?: string;
  type?: "text" | "search" | "number" | "email" | "password";
}>();
const model = defineModel<string>({ default: "" });
const id = inject(fieldId, undefined);
</script>

<template>
  <div
    class="flex h-8 min-w-0 items-center gap-2 rounded-md bg-hover px-2.75 text-faint transition has-focus-visible:bg-selected has-focus-visible:inset-ring has-focus-visible:inset-ring-line-strong pointer-coarse:h-11"
  >
    <slot />
    <input
      :id
      v-model="model"
      :type
      :placeholder
      :aria-label="label"
      :autocomplete="type === 'password' ? 'current-password' : undefined"
      class="w-full min-w-0 bg-transparent text-fg outline-none placeholder:text-faint pointer-coarse:text-lg"
    />
  </div>
</template>
