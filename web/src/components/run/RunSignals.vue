<script setup lang="ts">
import { Pencil, Plus } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useFailure } from "../../api.ts";
import { withItem } from "../../lists.ts";
import { allOf, builtInBoard, calculatedOf, type Signal } from "../../signals.ts";
import FormulaEditor from "../formulas/FormulaEditor.vue";
import { type Formula, useFormulas } from "../formulas/formulas.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiSelect from "../ui/UiSelect.vue";
import NameEditor from "./NameEditor.vue";
import SignalPicker from "./SignalPicker.vue";
import { useSharedViews } from "./sharedViews.ts";
import { useRunViews, viewNames } from "./views.ts";

/**
 * Picks the view, and the signals to show among the run's. Formulas, names and a team's view are
 * edited from here.
 */
const { groups } = defineProps<{ groups: Map<string, Signal[]>; runId?: string }>();
const view = defineModel<string>("view", { required: true });
const shown = defineModel<string[]>("shown", { required: true });

const { isChanged, share, undo, isSharing, shareError } = useRunViews();
const failure = useFailure(shareError);
const options = computed(() =>
  viewNames.map((name) => ({
    label: name,
    value: name,
    text: isChanged.value && name === view.value ? `${name}, changed` : name,
  })),
);
const open = ref(false);

const { data: formulas } = useFormulas();
const { data: shared } = useSharedViews();
const carSignals = computed(() => allOf(groups).filter((signal) => !calculatedOf(signal.name)));
const naming = ref<Signal | string>();
const writing = ref(false);
const editing = ref<Formula>();

function openFormula(key?: string) {
  editing.value = formulas.value?.find((formula) => formula.key === key);
  open.value = false;
  writing.value = true;
}

function openEditor(signal: Signal) {
  if (calculatedOf(signal.name)) return openFormula(signal.name);
  openNaming(signal);
}

function openNaming(target: Signal | string) {
  open.value = false;
  naming.value = target;
}
watch(naming, (target) => {
  if (!target) open.value = true;
});

const editButtonClass = "hidden group-focus-within:grid group-hover:grid pointer-coarse:grid";
</script>

<template>
  <UiSelect v-model="view" label="View" :options class="min-w-0 flex-1" />
  <SignalPicker v-model:shown="shown" v-model:open="open" :groups>
    <template #node="{ list }">
      <UiIconButton
        v-if="shared && builtInBoard(list[0].board)"
        :label="`Rename ${list[0].node}`"
        size="sm"
        :class="editButtonClass"
        @click="openNaming(list[0].board)"
      >
        <Pencil />
      </UiIconButton>
    </template>
    <template #signal="{ signal }">
      <UiIconButton
        v-if="calculatedOf(signal.name) ? runId : shared"
        :label="`Edit ${signal.label}`"
        size="sm"
        :class="editButtonClass"
        @click="openEditor(signal)"
      >
        <Pencil />
      </UiIconButton>
    </template>
    <template #footer>
      <UiButton v-if="runId" variant="quiet" size="sm" class="mt-2 justify-self-start" @click="openFormula()">
        <Plus />New formula
      </UiButton>
      <div v-if="isChanged" class="sticky -bottom-2 -mx-2 -mb-2 grid gap-2 border-t border-line bg-popover px-3 py-2.5">
        <p v-if="failure" role="alert" class="text-sm text-crit">{{ failure }}</p>
        <div class="flex items-center gap-1.5">
          <UiButton variant="primary" size="sm" :disabled="isSharing" @click="share">Share with {{ view }}</UiButton>
          <UiButton variant="quiet" size="sm" @click="undo">Undo</UiButton>
        </div>
      </div>
    </template>
  </SignalPicker>
  <!-- Outside the list, which closes when an editor opens. -->
  <FormulaEditor
    v-if="runId"
    v-model:open="writing"
    :run-id
    :signals="carSignals"
    :formula="editing"
    @saved="shown = withItem(shown, $event, true)"
  />
  <NameEditor v-model="naming" :signals="carSignals" />
</template>
