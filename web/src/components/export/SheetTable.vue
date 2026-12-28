<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { computed, nextTick, ref } from "vue";
import type { MenuItem } from "../ui/types.ts";
import UiMenu from "../ui/UiMenu.vue";
import UiTextField from "../ui/UiTextField.vue";
import type { SheetColumn } from "./formats.ts";

/**
 * The first rows of a file as a spreadsheet: `lines` as read from it, the headings first. A heading
 * opens a menu that renames, moves or removes its column, unless `fixed`. The first column of a
 * file of `several` runs is their names.
 */
const { lines, fixed, several } = defineProps<{
  lines: string[][];
  fixed?: boolean;
  several?: boolean;
}>();
const columns = defineModel<SheetColumn[]>("columns", { required: true });

const rows = computed(() => lines.slice(1));
const headings = computed(() => {
  return (lines[0] ?? []).map((label, i) => {
    const cells = rows.value.map((row) => row[i]).filter(Boolean);
    const numbers = cells.every((cell) => Number.isFinite(Number(cell.replace(",", "."))));
    const column = several ? i - 1 : i;
    return {
      label,
      numbers: cells.length > 0 && numbers,
      column: !fixed && columns.value[column] ? column : -1,
    };
  });
});

const renaming = ref<number>();
const typed = ref("");
function rename() {
  const index = renaming.value;
  renaming.value = undefined;
  const heading = typed.value.trim();
  if (index === undefined || !heading || heading === columns.value[index].heading) return;
  columns.value = columns.value.with(index, { ...columns.value[index], heading });
}

/** Gives the focus back to the heading, where the keyboard left it. */
async function leave(event: KeyboardEvent) {
  const heading = (event.target as Element).closest("th");
  if (event.key === "Enter") rename();
  else renaming.value = undefined;
  await nextTick();
  heading?.querySelector("button")?.focus();
}

const without = (index: number) => columns.value.toSpliced(index, 1);
const moved = (index: number, to: number) => without(index).toSpliced(to, 0, columns.value[index]);

function menuOf(index: number): MenuItem[] {
  const startRenaming = () => {
    typed.value = columns.value[index].heading;
    renaming.value = index;
  };
  const change = (label: string, next: () => SheetColumn[]) => ({
    label,
    select: () => {
      columns.value = next();
    },
  });
  return [
    { label: "Rename", select: startRenaming },
    ...(index > 0 ? [change("Move left", () => moved(index, index - 1))] : []),
    ...(index < columns.value.length - 1
      ? [change("Move right", () => moved(index, index + 1))]
      : []),
    change("Remove", () => without(index)),
  ];
}

const line = "border-r border-b border-line last:border-r-0";
const numberCell = "w-px pr-3.5 pl-4.5 text-left text-xs font-normal text-faint sm:pl-10";
</script>

<template>
  <table class="num min-w-full border-separate border-spacing-0 whitespace-nowrap">
    <thead>
      <tr>
        <td class="sticky top-0 z-10 bg-screen" :class="[line, numberCell]" />
        <th
          v-for="({ label, numbers, column }, i) in headings"
          :key="i"
          scope="col"
          class="sticky top-0 z-10 h-10 bg-screen p-0 font-semibold pointer-coarse:h-11"
          :class="line"
        >
          <UiTextField
            v-if="column >= 0 && column === renaming"
            v-model="typed"
            label="Column name"
            class="mx-1 min-w-40"
            take-focus
            @keydown.enter.prevent="leave"
            @keydown.esc="leave"
            @focusout="rename"
          />
          <UiMenu v-else-if="column >= 0" :items="menuOf(column)" :align="numbers ? 'end' : 'start'">
            <button
              type="button"
              class="flex size-full cursor-pointer items-center gap-1.5 px-3.5 transition-colors hover:bg-hover"
              :class="{ 'justify-end': numbers }"
            >
              {{ label }}<ChevronDown class="size-3.5 text-faint" />
            </button>
          </UiMenu>
          <div v-else class="px-3.5" :class="numbers ? 'text-right' : 'text-left'">{{ label }}</div>
        </th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="(row, number) in rows" :key="number">
        <th scope="row" :class="[line, numberCell]">{{ number + 1 }}</th>
        <td
          v-for="({ numbers }, i) in headings"
          :key="i"
          class="h-7.5 px-3.5 pointer-coarse:h-9"
          :class="[line, { 'text-right': numbers }]"
        >
          {{ row[i] }}
        </td>
      </tr>
    </tbody>
  </table>
</template>
