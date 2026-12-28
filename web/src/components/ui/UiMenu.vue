<script setup lang="ts">
import { Check } from "@lucide/vue";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "reka-ui";
import type { MenuItem } from "./types.ts";

/** A list of actions that opens from the button in the default slot, such as a chart's options. */
const { items, align = "end" } = defineProps<{ items: MenuItem[]; align?: "start" | "end" }>();
/** Closing gives the focus back to the button; prevent the event to move it elsewhere. */
const emit = defineEmits<{ closed: [event: Event] }>();
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <slot />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        :align
        :side-offset="6"
        :collision-padding="8"
        class="popover grid max-h-(--reka-dropdown-menu-content-available-height) min-w-55 origin-(--reka-dropdown-menu-content-transform-origin) overflow-y-auto p-1.5"
        @close-auto-focus="emit('closed', $event)"
      >
        <template v-for="(item, index) in items" :key="index">
          <DropdownMenuSeparator v-if="item === 'separator'" class="my-1.25 h-px bg-line" />
          <DropdownMenuLabel v-else-if="'heading' in item" class="px-2.5 pt-1.5 pb-1 text-sm text-faint">
            {{ item.heading }}
          </DropdownMenuLabel>
          <component
            :is="item.checked === undefined ? DropdownMenuItem : DropdownMenuCheckboxItem"
            v-else
            :model-value="item.checked"
            class="flex h-8 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 whitespace-nowrap outline-none data-highlighted:bg-hover pointer-coarse:h-11"
            @select="item.select"
          >
            {{ item.label }}
            <span v-if="item.hint" class="ml-auto pl-4 text-sm text-faint">{{ item.hint }}</span>
            <Check v-if="item.checked" class="ml-auto size-4 text-muted" />
          </component>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
