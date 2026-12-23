<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import { useFailure } from "../../api.ts";
import { boardKey, builtInBoard, builtInSignal, nodeLabel, type Signal } from "../../signals.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiFormActions from "../ui/UiFormActions.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiSegmented from "../ui/UiSegmented.vue";
import UiTextField from "../ui/UiTextField.vue";
import { useSaveName } from "./sharedViews.ts";

/**
 * Names one of the run's `signals` for everyone and chooses its chart, or names a board, given as
 * the car calls it. An empty field goes back to what the app shows by itself. Closed without one.
 */
const { signals } = defineProps<{ signals: Signal[] }>();
const edited = defineModel<Signal | string>();

const signal = computed(() => (typeof edited.value === "object" ? edited.value : undefined));
const builtIn = computed(() =>
  signal.value
    ? builtInSignal(signal.value.name)
    : { label: builtInBoard(String(edited.value)) ?? "", chart: undefined, digits: 0 },
);
/** Those the signal can join: a chart has one unit. */
const charts = computed(() => {
  const others = signals.filter(
    ({ name, unit }) => name !== signal.value?.name && unit === signal.value?.unit,
  );
  return [...new Set(others.map(({ chart }) => chart))];
});

const draft = ref({ label: "", chart: "", digits: "0" });
const save = useSaveName();
const failure = useFailure(save.error);
watch(edited, (opened) => {
  if (!opened) return;
  save.reset();
  if (typeof opened === "string") draft.value = { label: nodeLabel(opened), chart: "", digits: "0" };
  else {
    const { label, chart, digits } = opened;
    draft.value = { label, chart: chart === label ? "" : chart, digits: String(digits) };
  }
});

/** What someone chose, or null for what the app does by itself. */
const choice = <T,>(value: T, own?: T) => (value === "" || value === own ? null : value);

function submit() {
  if (!edited.value || save.isPending.value) return;
  const chart = draft.value.chart.trim();
  const known = charts.value.find((each) => each.toLowerCase() === chart.toLowerCase());
  const { label, chart: ownChart, digits } = builtIn.value;
  save.mutate(
    {
      key: signal.value?.name ?? boardKey(String(edited.value)),
      label: choice(draft.value.label.trim(), label),
      chart: choice(known ?? chart, ownChart),
      digits: choice(Number(draft.value.digits), digits),
    },
    { onSuccess: () => (edited.value = undefined) },
  );
}

const chartList = useId();
</script>

<template>
  <UiDialog :open="edited !== undefined" :title="signal ? 'Edit signal' : 'Edit board'" @update:open="edited = undefined">
    <form class="grid grid-cols-1 gap-5" @submit.prevent="submit">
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
      <UiFormActions :can-save="!save.isPending.value" :error="failure" @cancel="edited = undefined" />
    </form>
  </UiDialog>
</template>
