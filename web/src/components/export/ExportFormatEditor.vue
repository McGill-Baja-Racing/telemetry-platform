<script setup lang="ts">
import { ArrowUp, X } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useFailure } from "../../api.ts";
import { teamOptions } from "../../navigation.ts";
import { signalLabel } from "../../signals.ts";
import UiFormActions from "../ui/UiFormActions.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiSelect from "../ui/UiSelect.vue";
import UiTextField from "../ui/UiTextField.vue";
import {
  columnLabel,
  type Draft,
  newColumn,
  times,
  useDeleteFormat,
  useSaveFormat,
} from "./formats.ts";

/**
 * A format being written, in place of the one shown, with the run's `signals` to pick from. Enter
 * saves and Escape cancels. Emits `done` with the id of the format saved, or none once deleted.
 */
const { signals } = defineProps<{ signals: { name: string; units: string }[] }>();
const draft = defineModel<Draft>({ required: true });
const emit = defineEmits<{ done: [id?: number]; cancel: [] }>();

const rowOptions = computed(() => [
  ...[1, 10, 20, 50, 100, 200].map((hz) => ({ label: `${hz} a second`, value: String(hz) })),
  ...signals.map(({ name }) => ({ label: `Per ${signalLabel(name)} sample`, value: name })),
]);
/** A rate, such as "100", or the name of the signal whose samples make the rows. */
const rows = computed({
  get: () => ("hz" in draft.value.rows ? String(draft.value.rows.hz) : draft.value.rows.signal),
  set: (value: string) => {
    draft.value.rows = /^\d+$/.test(value) ? { hz: Number(value) } : { signal: value };
  },
});

const units = computed(() => new Map(signals.map((signal) => [signal.name, signal.units])));
const addable = computed(() => {
  const used = new Set(draft.value.columns.map((column) => column.signal));
  return [...Object.keys(times), ...signals.map((signal) => signal.name)]
    .filter((name) => !used.has(name))
    .map((name) => ({ label: columnLabel(name), value: name }));
});
const adding = ref<string>();
watch(adding, (signal) => {
  if (!signal) return;
  draft.value.columns.push(newColumn(signal, units.value.get(signal)));
  adding.value = undefined;
});

function moveUp(index: number) {
  const { columns } = draft.value;
  columns.splice(index - 1, 0, ...columns.splice(index, 1));
}

const complete = computed(
  () =>
    draft.value.name.trim() !== "" &&
    draft.value.columns.some((column) => !times[column.signal]) &&
    draft.value.columns.every((column) => column.heading.trim() !== ""),
);

const save = useSaveFormat();
const remove = useDeleteFormat();
const error = useFailure(save.error, remove.error);

function submit() {
  if (complete.value) save.mutate(draft.value, { onSuccess: (format) => emit("done", format.id) });
}
</script>

<template>
  <form class="grid gap-6" @submit.prevent="submit" @keydown.esc="emit('cancel')">
    <div class="flex flex-wrap gap-2">
      <UiTextField v-model="draft.name" label="Format name" placeholder="Format name" class="min-w-48 flex-1" />
      <UiSelect v-model="draft.team" label="Team" :options="teamOptions" />
      <UiSelect v-model="rows" label="Rows" :options="rowOptions" />
    </div>

    <div class="grid grid-cols-1">
      <!-- In a narrow panel, a column's signal goes above its name. -->
      <div class="hidden gap-3 pb-2 text-sm text-faint @lg:flex">
        <span class="flex-1">Signal</span>
        <span class="w-48 @xl:w-64">Column name</span>
        <span class="w-14 pointer-coarse:w-21" />
      </div>
      <ol class="grid grid-cols-1">
        <li
          v-for="(column, index) in draft.columns"
          :key="column.signal"
          class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-2 @lg:py-1.5"
        >
          <span class="min-w-0 basis-full truncate @lg:flex-1 @lg:basis-auto">{{ columnLabel(column.signal) }}</span>
          <UiTextField
            v-model="column.heading"
            :label="`Column of ${columnLabel(column.signal)}`"
            class="flex-1 font-mono text-xs @lg:w-48 @lg:flex-none @xl:w-64"
          />
          <span class="flex w-14 justify-end gap-1 pointer-coarse:w-21">
            <UiIconButton label="Move up" size="sm" :disabled="index === 0" @click="moveUp(index)">
              <ArrowUp />
            </UiIconButton>
            <UiIconButton :label="`Remove ${columnLabel(column.signal)}`" size="sm" @click="draft.columns.splice(index, 1)">
              <X />
            </UiIconButton>
          </span>
        </li>
      </ol>
      <UiSelect v-model="adding" label="Add" placeholder="a column" :options="addable" class="mt-2 justify-self-start" />
    </div>

    <UiFormActions
      class="border-t border-line pt-5"
      :can-save="complete && !save.isPending.value"
      :deletable="draft.id !== undefined"
      :error
      @cancel="emit('cancel')"
      @delete="remove.mutate(draft.id as number, { onSuccess: () => emit('done') })"
    />
  </form>
</template>
