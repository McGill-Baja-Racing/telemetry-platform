<script setup lang="ts">
import { inject, onMounted, useTemplateRef } from "vue";
import { fieldId } from "./field.ts";

/**
 * A text input, with an optional icon in the default slot. Give it a `label` when no UiFormRow
 * names it. `list` is the id of a `<datalist>` of suggestions. With `takeFocus` it takes the focus
 * as it appears, its text selected, or the caret at the end of a `multiline` one, which grows with
 * what is written.
 */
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
// On mounting, before a dialog moves the focus to its close button: browsers ignore the
// `autofocus` attribute on what appears after the page has loaded.
onMounted(() => {
  if (!takeFocus) return;
  input.value?.focus();
  // A value is typed over; a longer text is added to.
  if (multiline) input.value?.setSelectionRange(model.value.length, model.value.length);
  else input.value?.select();
});
</script>

<template>
  <div
    class="flex min-w-0 items-center gap-2 rounded-md bg-hover px-2.75 text-faint transition has-focus-visible:bg-selected has-focus-visible:inset-ring has-focus-visible:inset-ring-line-strong"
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
      class="w-full min-w-0 bg-transparent text-fg outline-none placeholder:text-faint pointer-coarse:text-lg"
    />
  </div>
</template>
