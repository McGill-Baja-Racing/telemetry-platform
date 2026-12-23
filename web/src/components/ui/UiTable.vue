<script setup lang="ts" generic="Row extends object">
import { ArrowDown, ArrowUp, ChevronDown } from "@lucide/vue";
import { computed, ref } from "vue";
import { cellOf, groupRows, ROWS_AT_ONCE } from "./table.ts";
import type { Column, Sort } from "./types.ts";
import UiMore from "./UiMore.vue";

/**
 * Rows of runs, nodes, laps or events. A cell shows `row[column.key]` unless a slot named
 * `cell-<key>` renders it: `<template #cell-name="{ row }">…</template>`. An `optional` column is
 * left out on a phone, and a `fill` column shrinks before the table has to scroll sideways.
 *
 * Clicking a `sortable` column sorts the rows by `row[column.key]` into `v-model:sort`. `group`
 * names the group of each row: neighbours with the same name share a heading. With
 * `v-model:collapsed`, a heading opens and closes its group, and the model lists the closed ones;
 * their rows stay in the page, `inert` and at no height, so the columns keep their widths.
 * `active` marks the row shown elsewhere, such as in a preview, and makes rows emit `pick` when
 * clicked.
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
const emit = defineEmits<{ pick: [row: Row] }>();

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

function toggle(name: string, open: boolean) {
  const others = (collapsed.value ?? []).filter((other) => other !== name);
  collapsed.value = open ? [...others, name] : others;
}

/** Numbers, such as dates and durations, sort largest first; text sorts from A. */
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

/**
 * Picked rows have a background, so cells keep room inside it on both sides. Every cell pads its
 * left, since an optional first column can be hidden.
 */
const padding = computed(() => (active ? "pl-2.5 pr-3.5 last:pr-2.5" : "pr-6 last:pr-0"));
</script>

<template>
  <!-- Sideways only: a checkbox's touch area passes the last row by a pixel, which must not scroll. -->
  <div class="relative overflow-x-auto overflow-y-hidden" :class="{ '-mx-2.5': active }">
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
                'hidden sm:table-cell': column.optional,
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
      <tbody v-for="part in groups" :key="part.name">
        <tr v-if="part.name">
          <th :colspan="columns.length" scope="rowgroup" class="pt-7.5 pb-2.5 font-semibold" :class="{ 'pl-2.5': active }">
            <button
              v-if="collapsed"
              type="button"
              :aria-expanded="part.open"
              class="-my-1 flex w-full cursor-pointer items-center gap-1.5 py-1 text-left pointer-coarse:-my-3 pointer-coarse:py-3"
              @click="toggle(part.name, part.open)"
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
          class="group"
          :class="{ 'cursor-pointer': active }"
          :aria-current="active?.(row) || undefined"
          @click="active && emit('pick', row)"
        >
          <td
            v-for="column in columns"
            :key="column.key"
            class="first:rounded-l-md last:rounded-r-md"
            :class="[
              padding,
              {
                'border-t border-line py-2.5': part.open,
                'num text-right': column.align === 'right',
                'hidden sm:table-cell': column.optional,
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
