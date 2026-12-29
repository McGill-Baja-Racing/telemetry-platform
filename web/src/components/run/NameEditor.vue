<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { boardKey, builtInBoard, builtInSignal, nodeLabel, type Signal } from "../../signals.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiForm from "../ui/UiForm.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiSegmented from "../ui/UiSegmented.vue";
import UiTextField from "../ui/UiTextField.vue";
import { useSaveName } from "./sharedViews.ts";

const { named, signals } = defineProps<{
  /** A signal, or a board. */
  named: Signal | string;
  signals: Signal[];
}>();
const emit = defineEmits<{ close: [] }>();

const signal = typeof named === "string" ? undefined : named;
const { key, builtIn, label, chart, digits } =
  typeof named === "string"
    ? {
        key: boardKey(named),
        builtIn: { label: builtInBoard(named) ?? "", chart: undefined, digits: 0 },
        label: nodeLabel(named),
        chart: "",
        digits: 0,
      }
    : { ...named, key: named.name, builtIn: builtInSignal(named.name) };

const draft = ref({ label, chart: chart === label ? "" : chart, digits: String(digits) });
const charts = computed(() => {
  const others = signals.filter(({ name, unit }) => name !== signal?.name && unit === signal?.unit);
  return [...new Set(others.map(({ chart }) => chart))];
});

const save = useSaveName();
const choice = <T,>(value: T, own?: T) => (value === "" || value === own ? null : value);

function submit() {
  const typed = draft.value.chart.trim();
  const known = charts.value.find((each) => each.toLowerCase() === typed.toLowerCase());
  save.mutate(
    {
      key,
      label: choice(draft.value.label.trim(), builtIn.label),
      chart: choice(known ?? typed, builtIn.chart),
      digits: choice(Number(draft.value.digits), builtIn.digits),
    },
    { onSuccess: () => emit("close") },
  );
}

const chartList = useId();
</script>

<template>
  <UiDialog open :title="signal ? 'Edit signal' : 'Rename node'" @update:open="emit('close')">
    <UiForm :saving="save" @save="submit" @cancel="emit('close')">
      <UiFormRow label="Name">
        <UiTextField v-model="draft.label" :placeholder="builtIn.label" take-focus />
      </UiFormRow>
      <div v-if="signal" class="flex flex-wrap items-end gap-x-5 gap-y-3">
        <UiFormRow label="Chart" class="min-w-60 flex-1">
          <UiTextField v-model="draft.chart" :list="chartList" :placeholder="builtIn.chart ?? (draft.label || builtIn.label)" />
          <datalist :id="chartList">
            <option v-for="chart in charts" :key="chart" :value="chart" />
          </datalist>
        </UiFormRow>
        <div class="grid gap-1.5">
          <span class="text-sm font-medium text-muted">Decimals</span>
          <UiSegmented v-model="draft.digits" label="Decimals" :options="['0', '1', '2', '3'].map((value) => ({ label: value, value }))" />
        </div>
      </div>
    </UiForm>
  </UiDialog>
</template>
