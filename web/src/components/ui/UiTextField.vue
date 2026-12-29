<script setup lang="ts">
import { inject, onMounted, useTemplateRef } from "vue";
import { fieldId } from "./field.ts";

const {
  label,
  placeholder,
  type = "text",
  list,
  takeFocus,
  multiline,
} = defineProps<{
  label?: string;
  placeholder?: string;
  type?: "text" | "search" | "number" | "email" | "password" | "date";
  list?: string;
  takeFocus?: boolean;
  multiline?: boolean;
}>();
const model = defineModel<string>({ default: "" });
const id = inject(fieldId, undefined);

const input = useTemplateRef("input");
// Browsers ignore `autofocus` on what appears after load, and a dialog focuses its close button.
onMounted(() => {
  if (!takeFocus) return;
  input.value?.focus();
  if (multiline) input.value?.setSelectionRange(model.value.length, model.value.length);
  else input.value?.select();
});
</script>

<template>
  <!-- biome-ignore lint/a11y/noLabelWithoutControl: it wraps the field, which `label` or UiFormRow names -->
  <label
    class="flex min-w-0 cursor-text items-center gap-2 rounded-md bg-hover px-2.75 text-faint transition has-focus-visible:bg-selected has-focus-visible:inset-ring has-focus-visible:inset-ring-faint"
    :class="multiline ? 'py-2' : 'h-8 pointer-coarse:h-11'"
  >
    <slot />
    <textarea
      v-if="multiline"
      :id
      ref="input"
      v-model="model"
      :placeholder
      :aria-label="label"
      class="field-sizing-content min-h-16 w-full min-w-0 resize-none bg-transparent text-fg outline-none placeholder:text-faint pointer-coarse:text-lg"
    />
    <input
      v-else
      :id
      ref="input"
      v-model="model"
      :type
      :list
      :placeholder
      :aria-label="label"
      :autocomplete="type === 'password' ? 'current-password' : undefined"
      class="w-full min-w-0 self-stretch bg-transparent text-fg outline-none placeholder:text-faint pointer-coarse:text-lg"
    />
  </label>
</template>
