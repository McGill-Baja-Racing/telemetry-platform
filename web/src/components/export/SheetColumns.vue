<script setup lang="ts">
import { Search } from "@lucide/vue";
import { computed, ref } from "vue";
import { matches } from "../../search.ts";
import type { Option } from "../ui/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiCheckbox from "../ui/UiCheckbox.vue";
import UiSelect from "../ui/UiSelect.vue";
import UiTextField from "../ui/UiTextField.vue";
import { columnLabel, newColumn, type SheetColumn, times } from "./formats.ts";
import SaveFormat from "./SaveFormat.vue";
import { hasSignal, type Sheet } from "./sheet.ts";

/**
 * Picks the columns of the file: a set of them from `options`, then each of the run's `signals` by
 * its box, and keeps them as a format for the team.
 */
const { sheet, options, signals } = defineProps<{
  sheet: Sheet;
  options: Option[];
  signals: { name: string; units: string }[];
}>();
/** The value of the option picked. */
const picked = defineModel<string>("picked", { required: true });
const emit = defineEmits<{ columns: [columns: SheetColumn[]] }>();

const units = computed(() => new Map(signals.map(({ name, units }) => [name, units])));
/** A saved format can ask for signals that this run does not have. */
const names = computed(() => [
  ...new Set([
    ...Object.keys(times),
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

const isTicked = (name: string) => sheet.columns.some(({ signal }) => signal === name);
function tick(name: string, on: boolean) {
  const others = sheet.columns.filter(({ signal }) => signal !== name);
  const column = newColumn(name, units.value.get(name));
  if (!on) emit("columns", others);
  else emit("columns", times[name] ? [column, ...others] : [...others, column]);
}

const savable = computed(() => !sheet.raw && hasSignal(sheet));
const saving = ref(false);
const updated = ref<number>();
function save(id?: number) {
  updated.value = id;
  saving.value = true;
}
</script>

<template>
  <div class="flex min-h-0 flex-col gap-2">
    <UiSelect v-model="picked" label="Columns" :options />
    <UiTextField v-model="query" type="search" label="Find a signal" placeholder="Find a signal"><Search /></UiTextField>
    <ul class="-mx-2 min-h-0 flex-1 overflow-y-auto">
      <li v-for="{ name, label, unit } in found" :key="name">
        <!-- biome-ignore lint/a11y/noLabelWithoutControl: it wraps the box, which has its own name -->
        <label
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
      <UiButton v-if="sheet.id !== undefined" class="flex-1 justify-center" :disabled="!savable" @click="save(sheet.id)">Update format</UiButton>
      <UiButton class="flex-1 justify-center" :disabled="!savable" @click="save()">
        {{ sheet.id === undefined ? "Save as a format" : "Save as new" }}
      </UiButton>
    </div>
    <SaveFormat
      :id="updated"
      v-model:open="saving"
      :sheet
      @saved="picked = String($event)"
      @deleted="picked = options[0].value"
    />
  </div>
</template>
