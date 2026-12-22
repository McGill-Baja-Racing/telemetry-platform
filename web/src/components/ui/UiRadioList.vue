<script setup lang="ts" generic="T extends string">
import { RadioGroupItem, RadioGroupRoot } from "reka-ui";
import type { Option } from "./types.ts";

/**
 * One pick among options that each need a line of detail, such as export formats. `aside` is shown
 * at the end of an option, such as who it belongs to.
 */
const { options, label } = defineProps<{
  options: (Option<T> & { detail: string; aside?: string })[];
  label: string;
}>();
const model = defineModel<T>();
</script>

<template>
  <RadioGroupRoot v-model="model" :aria-label="label" class="grid gap-2">
    <RadioGroupItem
      v-for="option in options"
      :key="option.value"
      :value="option.value"
      class="group flex cursor-pointer items-start gap-3 rounded-lg px-3.5 py-3 text-left inset-ring inset-ring-line-strong transition hover:bg-hover data-[state=checked]:bg-hover data-[state=checked]:inset-ring-fg pointer-coarse:py-3.5"
    >
      <span
        class="mt-0.5 size-4 flex-none rounded-full inset-ring-2 inset-ring-line-strong transition-shadow group-data-[state=checked]:inset-ring-5 group-data-[state=checked]:inset-ring-fg"
      />
      <span class="grid min-w-0 flex-1 gap-0.5">
        <span class="flex items-baseline justify-between gap-3">
          <b class="truncate font-semibold">{{ option.label }}</b>
          <span v-if="option.aside" class="text-sm whitespace-nowrap text-faint">{{ option.aside }}</span>
        </span>
        <span class="text-sm text-pretty text-faint">{{ option.detail }}</span>
      </span>
    </RadioGroupItem>
  </RadioGroupRoot>
</template>
