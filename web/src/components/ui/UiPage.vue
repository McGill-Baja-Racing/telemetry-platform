<script setup lang="ts">
import { ChevronLeft, ChevronRight } from "@lucide/vue";
import { computed } from "vue";
import { type RouteLocationRaw, RouterLink } from "vue-router";

/**
 * The frame of every page: its title, or a `title` slot for a heading that does more, such as a
 * name that can be edited, up to three actions in the `actions` slot, a line about it in
 * `details`, then the page's sections. A page inside another one (a run inside Runs) names its
 * `parents`: a breadcrumb on a computer, a back button on a phone. The content is a container:
 * sections lay out in columns by the room they get (`@4xl:`), whether the sidebar shows or not.
 * With `fill`, the page is as high as the screen on a computer, for a section that grows into it.
 */
const { title, parents = [], fill } = defineProps<{
  title?: string;
  fill?: boolean;
  parents?: { label: string; to: RouteLocationRaw }[];
}>();

const back = computed(() => parents.at(-1));
</script>

<template>
  <div :class="{ 'lg:flex lg:min-h-full lg:flex-col': fill }">
    <nav
      v-if="parents.length"
      aria-label="Breadcrumb"
      class="hidden min-h-14 items-center gap-2 overflow-hidden border-b border-line py-2 pr-3.5 pl-10 font-medium whitespace-nowrap text-faint lg:flex"
    >
      <template v-for="(parent, index) in parents" :key="index">
        <ChevronRight v-if="index > 0" class="size-3.5" />
        <RouterLink :to="parent.to" class="hover:text-fg">{{ parent.label }}</RouterLink>
      </template>
    </nav>
    <RouterLink
      v-if="back"
      :to="back.to"
      class="flex min-h-11 items-center gap-0.5 px-2 text-muted lg:hidden"
    >
      <ChevronLeft class="size-5" />{{ back.label }}
    </RouterLink>
    <div
      class="@container mx-auto grid w-full max-w-page grid-cols-1 gap-5 px-4.5 pt-1.5 pb-8 sm:px-10"
      :class="fill ? 'sm:pt-6 sm:pb-6 lg:flex lg:flex-1 lg:flex-col' : 'sm:gap-10 sm:pt-10 sm:pb-16'"
    >
      <header class="grid gap-3">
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
