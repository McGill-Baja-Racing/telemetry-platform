<script setup lang="ts">
import { type RouteLocationRaw, RouterLink } from "vue-router";
import UiValue from "./UiValue.vue";

/** Up to four key values side by side, such as a run's best lap and top speed. */
const { items } = defineProps<{
  /** A line under the value, such as "−0.2 vs Nov 1": empty, it keeps its place. */
  items: {
    label: string;
    value: string;
    unit?: string;
    change?: string;
    hint?: string;
    to?: RouteLocationRaw;
  }[];
}>();
</script>

<template>
  <dl
    class="grid border-y border-line md:grid-flow-col md:grid-cols-none"
    :class="items.length === 3 ? 'grid-cols-3' : 'grid-cols-2'"
  >
    <div
      v-for="(item, index) in items"
      :key="item.label"
      class="grid min-w-0 content-start gap-1.25 border-line py-3 pr-3 md:pr-5 md:not-first:border-l md:not-first:pl-6"
      :class="{
        'border-l pl-3': items.length === 3 ? index > 0 : index % 2 === 1,
        'border-t': items.length !== 3 && index > 1,
        'md:border-t-0': index > 1,
      }"
    >
      <!-- On a phone a long label may use the padding before the rule. -->
      <dt class="truncate text-sm text-muted max-md:-mr-2">{{ item.label }}</dt>
      <dd>
        <component :is="item.to ? RouterLink : 'span'" :to="item.to" :class="{ 'hover:underline': item.to }">
          <UiValue :value="item.value" :unit="item.unit" class="text-3xl font-semibold md:text-4xl" />
        </component>
      </dd>
      <dd v-if="item.change !== undefined" class="num text-sm text-muted">{{ item.change || "\u00a0" }}</dd>
      <dd v-if="item.hint" class="text-sm text-faint">{{ item.hint }}</dd>
    </div>
  </dl>
</template>
