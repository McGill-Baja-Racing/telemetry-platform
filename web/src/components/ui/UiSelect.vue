<script setup lang="ts" generic="T extends string">
import { Check } from "@lucide/vue";
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from "reka-ui";
import { inject } from "vue";
import { fieldId } from "./field.ts";
import type { Option } from "./types.ts";
import UiPickerButton from "./UiPickerButton.vue";

/**
 * Picks one value from a list, such as a run or a driver. `label` is shown before the value: give
 * one when no UiFormRow names it. A class, such as a width, goes on the button: Reka's root renders
 * no element to take it.
 */
defineOptions({ inheritAttrs: false });
const { options, label, placeholder } = defineProps<{
  options: Option<T>[];
  label?: string;
  placeholder?: string;
}>();
const model = defineModel<T>();
const id = inject(fieldId, undefined);
</script>

<template>
  <SelectRoot v-model="model">
    <SelectTrigger as-child :aria-label="label">
      <UiPickerButton :id :label v-bind="$attrs">
        <SelectValue :placeholder class="flex-1 truncate text-left data-placeholder:font-normal data-placeholder:text-faint" />
      </UiPickerButton>
    </SelectTrigger>
    <SelectPortal>
      <SelectContent
        position="popper"
        :side-offset="6"
        class="popover max-h-(--reka-select-content-available-height) min-w-(--reka-select-trigger-width) origin-(--reka-select-content-transform-origin) p-1.5"
      >
        <SelectViewport>
          <SelectItem
            v-for="option in options"
            :key="option.value"
            :value="option.value"
            class="flex h-8 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 outline-none select-none data-highlighted:bg-hover pointer-coarse:h-11"
          >
            <SelectItemText>{{ option.label }}</SelectItemText>
            <SelectItemIndicator class="ml-auto">
              <Check class="size-3.5" />
            </SelectItemIndicator>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
