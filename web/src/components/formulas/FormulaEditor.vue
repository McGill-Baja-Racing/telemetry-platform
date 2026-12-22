<script setup lang="ts">
import { Plus } from "@lucide/vue";
import { refDebounced } from "@vueuse/core";
import { computed, ref, useId, useTemplateRef, watch } from "vue";
import { useFailure } from "../../api.ts";
import { teamNamed, teamOptions } from "../../navigation.ts";
import type { Signal } from "../../signals.ts";
import LineChart from "../chart/LineChart.vue";
import { useChartView } from "../chart/useChartView.ts";
import { useRunViews } from "../run/views.ts";
import type { MenuItem } from "../ui/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiDialog from "../ui/UiDialog.vue";
import UiFormActions from "../ui/UiFormActions.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiMenu from "../ui/UiMenu.vue";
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

const input = useTemplateRef("input");
/** Set by an insertion until its menu has closed, since a closing menu moves the focus. */
let caret: number | undefined;

/** Inserts `text` at the caret, which then goes to its first gap, such as inside `abs()`. */
function insert(text: string) {
  const { expression } = draft.value;
  const { selectionStart: start, selectionEnd: end } = input.value as HTMLTextAreaElement;
  draft.value.expression = expression.slice(0, start) + text + expression.slice(end);
  const gap = text.search(/\(\)|\(,/);
  caret = start + (gap < 0 ? text.length : gap + 1);
}

function backToFormula(event: Event) {
  if (caret === undefined) return;
  event.preventDefault();
  input.value?.focus();
  input.value?.setSelectionRange(caret, caret);
  caret = undefined;
}

const inserts = computed<{ label: string; items: MenuItem[] }[]>(() => [
  {
    label: "Signal",
    items: signals.map(({ label, name }) => ({ label, hint: name, select: () => insert(name) })),
  },
  {
    label: "Function",
    items: formulaFunctions.map(({ call, help, insert: text }) => ({
      label: call,
      hint: help,
      select: () => insert(text),
    })),
  },
]);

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

/** Why there is no preview to show. */
const missing = computed(() => {
  if (!draft.value.expression.trim()) return "Type a formula to see it on this run";
  if (previewError.value) return "No preview";
  if (!preview.data.value) return "Calculating…";
  if (preview.data.value.time.length === 0) return "These signals have no samples in this run";
  return undefined;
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
        <UiFormRow label="Team" class="sm:col-span-2">
          <UiSelect v-model="draft.team" :options="teamOptions" />
        </UiFormRow>
      </div>

      <div class="grid grid-cols-1 gap-1.5">
        <label :for="formulaId" class="text-sm font-medium text-muted">Formula</label>
        <textarea
          :id="formulaId"
          ref="input"
          v-model="draft.expression"
          rows="2"
          spellcheck="false"
          placeholder="engine_rpm / bearing_rpm"
          class="field-sizing-content min-h-16 resize-none rounded-md bg-hover px-2.75 py-2 font-mono text-sm outline-none placeholder:text-faint focus-visible:bg-selected focus-visible:inset-ring focus-visible:inset-ring-line-strong pointer-coarse:text-lg"
          @keydown.enter.exact.prevent="submit"
        />
        <div class="flex flex-wrap items-center gap-x-1 gap-y-1.5">
          <UiMenu v-for="menu in inserts" :key="menu.label" :items="menu.items" align="start" @closed="backToFormula">
            <UiButton variant="quiet" size="sm"><Plus />{{ menu.label }}</UiButton>
          </UiMenu>
          <p v-if="previewError" role="alert" class="min-w-48 flex-1 text-sm text-crit sm:text-right">
            {{ previewError }}
          </p>
        </div>
      </div>

      <div class="grid min-h-50 grid-cols-1 rounded-lg bg-raised px-4 pt-3 pb-2">
        <p v-if="missing" class="place-self-center text-center text-faint">{{ missing }}</p>
        <LineChart
          v-else-if="preview.data.value"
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
