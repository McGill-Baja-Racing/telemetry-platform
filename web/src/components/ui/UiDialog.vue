<script setup lang="ts">
import { X } from "@lucide/vue";
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "reka-ui";
import UiIconButton from "./UiIconButton.vue";

/**
 * A window over the page for a task that needs room, such as writing a formula. The default slot is
 * its content. Escape or the close button closes it; a click beside it does not, or what was typed
 * would be lost.
 */
const { title } = defineProps<{ title: string }>();
const open = defineModel<boolean>("open", { required: true });
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <!-- The window sits in the overlay, so a tall one scrolls. -->
      <DialogOverlay class="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-scrim p-4">
        <DialogContent class="popover grid w-full max-w-2xl grid-cols-1 gap-5 p-6 max-sm:p-4.5" :aria-describedby="undefined" @interact-outside.prevent>
          <div class="flex items-center justify-between gap-4">
            <DialogTitle as="h2">{{ title }}</DialogTitle>
            <DialogClose as-child>
              <UiIconButton label="Close" class="-my-1 -mr-2"><X /></UiIconButton>
            </DialogClose>
          </div>
          <slot />
        </DialogContent>
      </DialogOverlay>
    </DialogPortal>
  </DialogRoot>
</template>
