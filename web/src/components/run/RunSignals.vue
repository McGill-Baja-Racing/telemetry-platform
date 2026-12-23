<script setup lang="ts">
import { Pencil, Plus, Search } from "@lucide/vue";
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { computed, ref, watch } from "vue";
import { useFailure } from "../../api.ts";
import { matches } from "../../search.ts";
import { builtInBoard, calculatedOf, type Signal } from "../../signals.ts";
import FormulaEditor from "../formulas/FormulaEditor.vue";
import { type Formula, useFormulas } from "../formulas/formulas.ts";
import TeamFold from "../shell/TeamFold.vue";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiPickerButton from "../ui/UiPickerButton.vue";
import UiSelect from "../ui/UiSelect.vue";
import UiSignalToggle from "../ui/UiSignalToggle.vue";
import UiTextField from "../ui/UiTextField.vue";
import NameEditor from "./NameEditor.vue";
import { useSharedViews } from "./sharedViews.ts";
import { useRunViews, viewNames } from "./views.ts";

/**
 * The view to show, then a list of the run's signals by node to show or hide. Typing filters them,
 * and Enter shows the first one found. Formulas are written and edited from here on a run, `runId`,
 * signals and boards named, and a team's view shared.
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
const query = ref("");
/** A view can name signals this run does not have. */
const count = computed(
  () => [...groups.values()].flat().filter((signal) => shown.value.includes(signal.name)).length,
);

const found = computed(() => {
  const matching = [...groups.values()]
    .flat()
    .filter((signal) => matches(`${signal.label} ${signal.name}`, query.value.trim()));
  return Map.groupBy(matching, (signal) => signal.node);
});

function show(name: string, on: boolean) {
  const others = shown.value.filter((n) => n !== name);
  shown.value = on ? [...others, name] : others;
}

const { data: formulas } = useFormulas();
const { data: shared } = useSharedViews();
const carSignals = computed(() => [...groups.values()].flat().filter((s) => !calculatedOf(s.name)));
/** The signal or the board being named. */
const naming = ref<Signal | string>();
const writing = ref(false);
/** The formula being edited, or none for a new one. */
const editing = ref<Formula>();

function write(key?: string) {
  editing.value = formulas.value?.find((formula) => formula.key === key);
  open.value = false;
  writing.value = true;
}

function edit(signal: Signal) {
  if (calculatedOf(signal.name)) return write(signal.name);
  name(signal);
}

function name(target: Signal | string) {
  open.value = false;
  naming.value = target;
}
/** Back to the list, for a new board has several signals to name in a row. */
watch(naming, (target) => {
  if (!target) open.value = true;
});

/** Shown on the row pointed at, and on every row of a touch screen. */
const edits = "hidden group-focus-within:grid group-hover:grid pointer-coarse:grid";

function showFirst() {
  const first = [...found.value.values()].flat().find((signal) => !shown.value.includes(signal.name));
  if (first) show(first.name, true);
  query.value = "";
}
</script>

<template>
  <UiSelect v-model="view" label="View" :options class="min-w-0 flex-1" />
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <UiPickerButton label="Signals"><span class="num">{{ count }}</span></UiPickerButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="end"
        :side-offset="6"
        aria-label="Signals"
        class="popover grid max-h-(--reka-popover-content-available-height) w-72 origin-(--reka-popover-content-transform-origin) grid-cols-1 gap-0.5 overflow-y-auto p-2"
      >
        <UiTextField v-model="query" type="search" label="Find a signal" placeholder="Find a signal" @keydown.enter="showFirst">
          <Search />
        </UiTextField>
        <template v-for="[node, list] in found" :key="node">
          <div class="group flex min-w-0 items-end pt-2">
            <h3 class="min-w-0 flex-1 truncate px-2 pb-1 text-sm text-faint">{{ node }}</h3>
            <UiIconButton
              v-if="shared && builtInBoard(list[0].board)"
              :label="`Rename ${node}`"
              size="sm"
              :class="edits"
              @click="name(list[0].board)"
            >
              <Pencil />
            </UiIconButton>
          </div>
          <!-- Other teams' formulas stay folded, unless shown or searched for. -->
          <TeamFold
            v-slot="{ shown: listed }"
            :items="list"
            :team-of="(signal) => calculatedOf(signal.name)?.team ?? ''"
            :keep="(signal) => !calculatedOf(signal.name) || shown.includes(signal.name) || query !== ''"
          >
            <div v-for="signal in listed" :key="signal.name" class="group flex min-w-0 items-center">
              <UiSignalToggle
                :model-value="shown.includes(signal.name)"
                :color="signal.color"
                :name="signal.label"
                :unit="signal.unit"
                @update:model-value="show(signal.name, $event)"
              />
              <UiIconButton
                v-if="calculatedOf(signal.name) ? runId : shared"
                :label="`Edit ${signal.label}`"
                size="sm"
                :class="edits"
                @click="edit(signal)"
              >
                <Pencil />
              </UiIconButton>
            </div>
          </TeamFold>
        </template>
        <p v-if="found.size === 0" class="px-2 pt-4 text-sm text-faint">No signal matches</p>
        <UiButton v-if="runId" variant="quiet" size="sm" class="mt-2 justify-self-start" @click="write()">
          <Plus />New formula
        </UiButton>
        <div v-if="isChanged" class="sticky -bottom-2 -mx-2 -mb-2 grid gap-2 border-t border-line bg-popover px-3 py-2.5">
          <p v-if="failure" role="alert" class="text-sm text-crit">{{ failure }}</p>
          <div class="flex items-center gap-1.5">
            <UiButton variant="primary" size="sm" :disabled="isSharing" @click="share">Share with {{ view }}</UiButton>
            <UiButton variant="quiet" size="sm" @click="undo">Undo</UiButton>
          </div>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
  <!-- Outside the list, which closes when an editor opens. -->
  <FormulaEditor
    v-if="runId"
    v-model:open="writing"
    :run-id
    :signals="carSignals"
    :formula="editing"
    @saved="show($event, true)"
  />
  <NameEditor v-model="naming" :signals="carSignals" />
</template>
