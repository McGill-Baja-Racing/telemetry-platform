<script setup lang="ts">
import { refDebounced } from "@vueuse/core";
import { computed, nextTick, ref, useId, useTemplateRef, watch } from "vue";
import { useFailure } from "../../api.ts";
import { teamNamed, teamOptions } from "../../navigation.ts";
import type { Signal } from "../../signals.ts";
import LineChart from "../chart/LineChart.vue";
import { useChartView } from "../chart/useChartView.ts";
import { useRunViews } from "../run/views.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiFormActions from "../ui/UiFormActions.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiSelect from "../ui/UiSelect.vue";
import UiTextField from "../ui/UiTextField.vue";
import {
  type Formula,
  type FormulaDraft,
  formulaFunctions,
  useDeleteFormula,
  useFormulaPreview,
  useSaveFormula,
} from "./formulas.ts";

/**
 * Writes a calculated signal, or edits `formula`, with the run's `signals` to insert and a preview
 * of what the charts show. Emits `saved` with the calculated signal's key.
 */
const { runId, signals, formula } = defineProps<{
  runId: string;
  signals: Signal[];
  formula?: Formula;
}>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ saved: [key: string] }>();

const { team } = useRunViews();
/** The formula to edit as a draft, or a blank one for the team of the run's view. */
function draftOf(edited?: Formula): FormulaDraft {
  if (!edited) return { name: "", expression: "", units: "", team: team.value };
  const { id, name, expression, units } = edited;
  return { id, name, expression, units, team: edited.team };
}

const draft = ref(draftOf());
const save = useSaveFormula();
const remove = useDeleteFormula();
watch(open, (opening) => {
  if (!opening) return;
  save.reset();
  remove.reset();
  draft.value = draftOf(formula);
});

/** Inserts `text` where the caret is, and puts the caret at its first gap, such as inside `abs()`. */
const input = useTemplateRef("input");
async function insert(text: string) {
  const field = input.value;
  const expression = draft.value.expression;
  const [start, end] = field ? [field.selectionStart, field.selectionEnd] : [expression.length, expression.length];
  draft.value.expression = expression.slice(0, start) + text + expression.slice(end);
  const gap = text.search(/\(\)|\(,/);
  const caret = start + (gap < 0 ? text.length : gap + 1);
  await nextTick();
  field?.focus();
  field?.setSelectionRange(caret, caret);
}

const chartView = useChartView();
const typed = refDebounced(computed(() => draft.value.expression), 400);
const { preview, error: previewError } = useFormulaPreview({
  run: () => runId,
  expression: typed,
  range: () => chartView?.view.value ?? null,
});
const color = computed(() => teamNamed(draft.value.team)?.color ?? "info");
const series = computed(() => {
  const values = preview.data.value?.values;
  return values ? [{ label: draft.value.name || "Formula", color: color.value, values }] : [];
});

const error = useFailure(save.error, remove.error);
const complete = computed(
  () => draft.value.name.trim() !== "" && draft.value.expression.trim() !== "" && !previewError.value,
);
function submit() {
  if (!complete.value) return;
  save.mutate(draft.value, {
    onSuccess: (saved) => {
      emit("saved", saved.key);
      open.value = false;
    },
  });
}

const formulaId = useId();
/** The buttons that insert a signal or a function. */
const chip = "inline-flex h-6.5 cursor-pointer items-center rounded-full px-2.5 text-muted inset-ring inset-ring-line-strong transition hover:bg-hover hover:text-fg active:scale-97 pointer-coarse:h-9";
</script>

<template>
  <UiDialog v-model:open="open" :title="formula ? 'Edit formula' : 'New formula'">
    <form class="grid grid-cols-1 gap-5" @submit.prevent="submit">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-6">
        <UiFormRow label="Name" class="sm:col-span-3">
          <UiTextField v-model="draft.name" placeholder="CVT ratio" />
        </UiFormRow>
        <UiFormRow label="Unit" class="sm:col-span-1">
          <UiTextField v-model="draft.units" placeholder="mm/s" />
        </UiFormRow>
        <UiSelect v-model="draft.team" label="Team" :options="teamOptions" class="self-end sm:col-span-2" />
      </div>

      <div class="grid grid-cols-1 gap-2">
        <label :for="formulaId" class="text-sm font-medium text-muted">Formula</label>
        <textarea
          :id="formulaId"
          ref="input"
          v-model="draft.expression"
          rows="2"
          spellcheck="false"
          placeholder="engine_rpm / bearing_rpm"
          class="min-h-16 resize-y rounded-md bg-hover px-2.75 py-2 font-mono text-sm outline-none placeholder:text-faint focus-visible:bg-selected focus-visible:inset-ring focus-visible:inset-ring-line-strong pointer-coarse:text-lg"
          @keydown.enter.exact.prevent="submit"
        />
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="signal in signals"
            :key="signal.name"
            type="button"
            :title="signal.name"
            :class="[chip, 'gap-1.5 text-sm']"
            @click="insert(signal.name)"
          >
            <span class="size-2 rounded-xs" :style="{ background: `var(--color-${signal.color})` }" />{{ signal.label }}
          </button>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="fn in formulaFunctions"
            :key="fn.name"
            type="button"
            :title="fn.help"
            :class="[chip, 'font-mono text-xs']"
            @click="insert(fn.insert)"
          >
            {{ fn.name }}
          </button>
        </div>
      </div>

      <div class="grid min-h-48 grid-cols-1 content-start rounded-lg bg-raised px-4 pt-3 pb-2">
        <p v-if="previewError" role="alert" class="py-2 text-crit">{{ previewError }}</p>
        <p v-else-if="!draft.expression.trim()" class="py-2 text-faint">Type a formula to see it on this run.</p>
        <p v-else-if="preview.data.value?.time.length === 0" class="py-2 text-faint">
          These signals have no samples in this run.
        </p>
        <p v-else-if="!preview.data.value" class="py-2 text-faint">Calculating…</p>
        <LineChart
          v-else
          :class="{ 'opacity-50': preview.isPlaceholderData.value || typed !== draft.expression }"
          :title="draft.name || 'Preview'"
          :unit="draft.units"
          :time="preview.data.value.time"
          :series
          :digits="2"
          :height="150"
        />
      </div>

      <UiFormActions
        :can-save="complete && !save.isPending.value"
        :deletable="formula !== undefined"
        :error
        @cancel="open = false"
        @delete="remove.mutate(formula?.id as number, { onSuccess: () => (open = false) })"
      />
    </form>
  </UiDialog>
</template>
