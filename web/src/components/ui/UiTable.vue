<script setup lang="ts" generic="Row extends object">
import { ArrowDown, ArrowUp, ChevronDown } from "@lucide/vue";
import { computed, nextTick, ref } from "vue";
import { withItem } from "../../lists.ts";
import { cellOf, groupRows, ROWS_AT_ONCE } from "./table.ts";
import type { Column, Sort } from "./types.ts";
import UiMore from "./UiMore.vue";

/**
 * A table: a slot `cell-<key>` renders a column's cells, else they show `row[column.key]`. `group`
 * gives each row a heading, which stays in view while its rows scroll and that `v-model:collapsed`
 * closes, its rows staying `inert` so columns keep their widths. A grouped table does not scroll
 * sideways. `active` marks the row shown elsewhere and makes rows emit `pick`, and `point` when the
 * pointer or the focus comes to one.
 */
const { columns, rows, rowKey, group, active } = defineProps<{
  columns: Column[];
  rows: Row[];
  rowKey: (row: Row) => string | number;
  group?: (row: Row) => string;
  active?: (row: Row) => boolean;
}>();
const sort = defineModel<Sort>("sort");
const collapsed = defineModel<string[]>("collapsed");
const emit = defineEmits<{ pick: [row: Row]; point: [row: Row] }>();

defineSlots<Record<`cell-${string}`, (props: { row: Row }) => unknown>>();

const drawn = ref(ROWS_AT_ONCE);
const groups = computed(() => {
  let left = drawn.value;
  return groupRows(rows, sort.value, group).flatMap((part) => {
    if (left <= 0) return [];
    const some = part.rows.slice(0, left);
    left -= some.length;
    const open = !collapsed.value?.includes(part.name);
    return [{ name: part.name, rows: some, count: part.rows.length, open }];
  });
});

async function toggle(name: string, isOpen: boolean, event: MouseEvent) {
  const body = (event.currentTarget as HTMLElement).closest("tbody");
  collapsed.value = withItem(collapsed.value ?? [], name, isOpen);
  if (!isOpen) return;
  // A heading stuck at the top stays under the pointer, and the next group comes up below it.
  await nextTick();
  body?.scrollIntoView({ block: "nearest" });
}

function sortBy(key: string) {
  const first = rows[0];
  const descending =
    sort.value?.key === key
      ? !sort.value.descending
      : first !== undefined && typeof cellOf(first, key) === "number";
  sort.value = { key, descending };
}

function ariaSort(key: string) {
  if (sort.value?.key !== key) return undefined;
  return sort.value.descending ? "descending" : "ascending";
}

const padding = computed(() => (active ? "pl-2.5 pr-3.5 last:pr-2.5" : "pr-6 last:pr-0"));
</script>

<template>
  <!-- Sideways only: a checkbox's touch area passes the last row by a pixel, which must not scroll.
       Grouped, no scrolling box at all, which would keep the headings from sticking. -->
  <div class="relative" :class="{ 'overflow-x-auto overflow-y-hidden': !group, '-mx-2.5': active }">
    <table class="w-full text-left whitespace-nowrap">
      <thead>
        <tr>
          <th
            v-for="column in columns"
            :key="column.key"
            scope="col"
            :aria-sort="ariaSort(column.key)"
            class="py-2 text-sm font-medium text-faint"
            :class="[
              padding,
              {
                'text-right': column.align === 'right',
                'hidden sm:table-cell': column.optional === true,
                'hidden @4xl:table-cell': column.optional === 'wide',
                'w-full max-w-0 min-w-32': column.fill,
              },
            ]"
          >
            <button
              v-if="column.sortable"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1 transition hover:text-fg"
              :class="{ 'text-fg': sort?.key === column.key }"
              @click="sortBy(column.key)"
            >
              {{ column.label }}
              <template v-if="sort?.key === column.key">
                <ArrowDown v-if="sort.descending" class="size-3.5" />
                <ArrowUp v-else class="size-3.5" />
              </template>
            </button>
            <template v-else>{{ column.label }}</template>
          </th>
        </tr>
      </thead>
      <tbody v-for="(part, index) in groups" :key="part.name" :class="{ '-scroll-mt-3.5': index > 0 }">
        <tr v-if="part.name">
          <!-- A later heading sticks higher, over the one before, its words at the same height. -->
          <th
            :colspan="columns.length"
            scope="rowgroup"
            class="sticky z-10 bg-screen pb-1.5 font-semibold"
            :class="[index > 0 ? '-top-3.5 pt-5' : 'top-0 pt-1.5', { 'pl-2.5': active }]"
          >
            <button
              v-if="collapsed"
              type="button"
              :aria-expanded="part.open"
              class="-my-1 flex w-full cursor-pointer items-center gap-1.5 py-1 text-left pointer-coarse:-my-3 pointer-coarse:py-3"
              @click="toggle(part.name, part.open, $event)"
            >
              {{ part.name }}
              <ChevronDown class="size-3.5 text-faint transition-transform" :class="{ '-rotate-90': !part.open }" />
              <span v-if="!part.open" class="num font-normal text-faint">{{ part.count }}</span>
            </button>
            <template v-else>{{ part.name }}</template>
          </th>
        </tr>
        <!-- A closed group keeps its rows at no height, so that the columns do not move. -->
        <tr
          v-for="row in part.rows"
          :key="rowKey(row)"
          :inert="!part.open"
          class="group outline-none"
          :class="{ 'cursor-pointer': active }"
          :tabindex="active ? -1 : undefined"
          :aria-current="active?.(row) || undefined"
          @click="active && emit('pick', row)"
          @pointerenter="emit('point', row)"
          @focusin="emit('point', row)"
        >
          <td
            v-for="column in columns"
            :key="column.key"
            class="first:rounded-l-md last:rounded-r-md"
            :class="[
              padding,
              {
                'border-t border-line py-2 pointer-coarse:py-2.5': part.open,
                'num text-right': column.align === 'right',
                'hidden sm:table-cell': column.optional === true,
                'hidden @4xl:table-cell': column.optional === 'wide',
                'w-full max-w-0 min-w-32': column.fill,
                'border-transparent bg-selected': active?.(row),
                'group-hover:bg-hover': active && !active(row),
              },
            ]"
          >
            <!-- Cut text keeps room around it for the focus outline of a link. -->
            <div :class="part.open ? { '-m-1 truncate p-1': column.fill } : 'h-0 overflow-hidden'">
              <slot :name="`cell-${column.key}`" :row>{{ cellOf(row, column.key) ?? "" }}</slot>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
    <UiMore v-model="drawn" :total="rows.length" />
  </div>
</template>
