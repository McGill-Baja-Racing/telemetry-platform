<script setup lang="ts">
import { Search } from "@lucide/vue";
import { computed, ref } from "vue";
import { matches } from "../../search.ts";
import type { Option } from "../ui/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiCheckbox from "../ui/UiCheckbox.vue";
import UiSelect from "../ui/UiSelect.vue";
import UiTextField from "../ui/UiTextField.vue";
import { columnLabel, newColumn, type SheetColumn, type Stat, stats, times } from "./formats.ts";
import SaveFormat from "./SaveFormat.vue";
import { hasData, type Sheet } from "./sheet.ts";

const { sheet, options, signals } = defineProps<{
  sheet: Sheet;
  options: Option[];
  signals: { name: string; units: string }[];
}>();
const picked = defineModel<string>("picked", { required: true });
const emit = defineEmits<{ columns: [columns: SheetColumn[]] }>();

const units = computed(() => new Map(signals.map(({ name, units }) => [name, units])));
const perLap = computed(() => "per" in sheet.rows);
/** A saved format can ask for signals that this run does not have. */
const names = computed(() => [
  ...new Set([
    ...(perLap.value ? [] : Object.keys(times)),
    ...units.value.keys(),
    ...sheet.columns.map(({ signal }) => signal),
  ]),
]);
const query = ref("");
const found = computed(() =>
  names.value
    .map((name) => ({ name, label: columnLabel(name), unit: units.value.get(name) }))
    .filter(({ name, label }) => matches(`${label} ${name}`, query.value.trim())),
);

const isTicked = (name: string, figure?: Stat) =>
  sheet.columns.some(({ signal, stat }) => signal === name && stat === figure);
function tick(name: string, on: boolean, figure?: Stat) {
  const others = sheet.columns.filter(({ signal, stat }) => signal !== name || stat !== figure);
  const column = newColumn(name, units.value.get(name), figure);
  if (!on) emit("columns", others);
  else emit("columns", times[name] ? [column, ...others] : [...others, column]);
}

const savable = computed(() => !sheet.raw && hasData(sheet));
const saving = ref<{ id?: number }>();
function show(format: string) {
  picked.value = format;
  saving.value = undefined;
}
</script>

<template>
  <div class="flex min-h-0 flex-col gap-2">
    <UiSelect v-model="picked" label="Columns" :options />
    <UiTextField v-model="query" type="search" label="Find a signal" placeholder="Find a signal"><Search /></UiTextField>
    <ul class="-mx-2 min-h-0 flex-1 overflow-y-auto">
      <li v-for="{ name, label, unit } in found" :key="name">
        <div v-if="perLap" class="flex min-h-8 items-center gap-0.5 px-2 py-1 pointer-coarse:min-h-11 pointer-coarse:py-0">
          <span class="min-w-0 flex-1 wrap-anywhere">{{ label }}</span>
          <button
            v-for="stat in stats"
            :key="stat"
            type="button"
            :aria-label="`${label} ${stat}`"
            :aria-pressed="isTicked(name, stat)"
            class="h-6 cursor-pointer rounded-sm px-1.5 text-xs font-medium capitalize transition-colors pointer-coarse:h-11 pointer-coarse:min-w-11"
            :class="isTicked(name, stat) ? 'bg-ink text-on-ink' : 'text-faint hover:bg-hover hover:text-fg'"
            @click="tick(name, !isTicked(name, stat), stat)"
          >
            {{ stat }}
          </button>
        </div>
        <!-- biome-ignore lint/a11y/noLabelWithoutControl: it wraps the box, which has its own name -->
        <label
          v-else
          class="flex min-h-8 items-center gap-2.5 rounded-sm px-2 py-1 pointer-coarse:min-h-11"
          :class="sheet.raw ? 'opacity-40' : 'cursor-pointer hover:bg-hover'"
        >
          <UiCheckbox :model-value="isTicked(name)" :label :disabled="sheet.raw" @update:model-value="tick(name, $event)" />
          <span class="min-w-0 flex-1 wrap-anywhere">{{ label }}</span>
          <span class="text-xs text-faint">{{ unit }}</span>
        </label>
      </li>
      <li v-if="found.length === 0" class="px-2 pt-2 text-sm text-faint">No signal matches</li>
    </ul>
    <div class="flex gap-2">
      <UiButton v-if="sheet.id !== undefined" class="flex-1 justify-center" :disabled="!savable" @click="saving = { id: sheet.id }">Update format</UiButton>
      <UiButton class="flex-1 justify-center" :disabled="!savable" @click="saving = {}">
        {{ sheet.id === undefined ? "Save as a format" : "Save as new" }}
      </UiButton>
    </div>
    <SaveFormat
      v-if="saving"
      :id="saving.id"
      :sheet
      @close="saving = undefined"
      @saved="show(String($event))"
      @deleted="show(options[0].value)"
    />
  </div>
</template>
