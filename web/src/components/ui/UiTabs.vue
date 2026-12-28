<script setup lang="ts" generic="T extends string">
import { TabsContent, TabsIndicator, TabsList, TabsRoot, TabsTrigger } from "reka-ui";

/**
 * Views of one thing, such as a run's charts, laps and notes. Each tab's content goes in a slot
 * named after its value: `<template #laps>…</template>`. Controls in the `controls` slot sit at the
 * end of the tabs' line, or under it on a phone.
 */
const { tabs } = defineProps<{ tabs: { label: string; value: T; count?: number }[] }>();
const model = defineModel<T>({ required: true });
</script>

<template>
  <TabsRoot v-model="model" class="grid grid-cols-1 gap-4">
    <div class="flex flex-wrap gap-y-2">
      <TabsList class="relative flex min-w-full flex-1 gap-x-5.5 overflow-x-auto border-b border-line scrollbar-none @2xl:min-w-0">
        <TabsTrigger
          v-for="tab in tabs"
          :key="tab.value"
          :value="tab.value"
          class="inline-flex h-11 flex-none cursor-pointer items-center justify-center gap-1.5 font-medium whitespace-nowrap text-faint transition-colors hover:text-fg data-[state=active]:text-fg pointer-coarse:min-w-11"
        >
          {{ tab.label }}
          <span v-if="tab.count !== undefined" class="num text-xs text-faint">{{ tab.count }}</span>
        </TabsTrigger>
        <TabsIndicator
          class="absolute bottom-0 left-0 h-0.5 w-(--reka-tabs-indicator-size) translate-x-(--reka-tabs-indicator-position) bg-fg transition-all duration-200"
        />
      </TabsList>
      <div v-if="$slots.controls" class="flex w-full items-center gap-2 border-line @2xl:w-auto @2xl:border-b">
        <slot name="controls" />
      </div>
    </div>
    <TabsContent v-for="tab in tabs" :key="tab.value" :value="tab.value">
      <slot :name="tab.value" />
    </TabsContent>
  </TabsRoot>
</template>
