<script setup lang="ts">
import { ChevronLeft } from "@lucide/vue";
import { useTitle } from "@vueuse/core";
import { type RouteLocationRaw, RouterLink } from "vue-router";

/**
 * The frame of every page: its title (or a `title` slot), `actions`, `details`, and `back`, the page
 * it was opened from. `title` names the browser's tab too, even beside a `title` slot. The content is
 * a container: sections lay out by the room they get (`@4xl:`). With `fill`, the page is as high as
 * the screen on a computer.
 */
const { title, back, fill } = defineProps<{
  title?: string;
  fill?: boolean;
  back?: { label: string; to: RouteLocationRaw };
}>();

// The name first: a narrow tab cuts the end.
useTitle(() => (title ? `${title} - BajaApp` : "BajaApp"));
</script>

<template>
  <div :class="{ 'lg:flex lg:min-h-full lg:flex-col': fill }">
    <div
      class="@container mx-auto grid w-full max-w-page grid-cols-1 gap-5 px-4.5 pt-1.5 pb-8 sm:px-10 sm:pt-6"
      :class="fill ? 'sm:pb-6 lg:flex lg:flex-1 lg:flex-col' : 'sm:gap-7 sm:pb-16'"
    >
      <header class="grid gap-3">
        <RouterLink
          v-if="back"
          :to="back.to"
          class="-mb-1.5 -ml-1.5 flex items-center gap-0.5 justify-self-start text-muted hover:text-fg pointer-coarse:-mt-1.5 pointer-coarse:min-h-11"
        >
          <ChevronLeft class="size-5" />{{ back.label }}
        </RouterLink>
        <div class="flex flex-wrap items-center justify-between gap-4">
          <slot name="title"><h1>{{ title }}</h1></slot>
          <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2.5">
            <slot name="actions" />
          </div>
        </div>
        <slot name="details" />
      </header>
      <slot />
    </div>
  </div>
</template>
