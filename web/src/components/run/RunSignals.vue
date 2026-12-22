<script setup lang="ts">
import { Pencil, Plus, Search } from "@lucide/vue";
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { computed, ref } from "vue";
import { calculatedOf, type Signal } from "../../signals.ts";
import FormulaEditor from "../formulas/FormulaEditor.vue";
import { type Formula, useFormulas } from "../formulas/formulas.ts";
import TeamFold from "../shell/TeamFold.vue";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiPickerButton from "../ui/UiPickerButton.vue";
import UiSelect from "../ui/UiSelect.vue";
import UiSignalToggle from "../ui/UiSignalToggle.vue";
import UiTextField from "../ui/UiTextField.vue";
import { viewNames } from "./views.ts";

/**
 * The view to show, then a list of the run's signals by node to show or hide. Typing filters them,
 * and Enter shows the first one found. Formulas of the run `runId` are written and edited from here.
 */
const { groups } = defineProps<{ groups: Map<string, Signal[]>; runId: string }>();
const view = defineModel<string>("view", { required: true });
const shown = defineModel<string[]>("shown", { required: true });

const options = viewNames.map((name) => ({ label: name, value: name }));
const open = ref(false);
const query = ref("");
/** A view can name signals this run does not have. */
const count = computed(
  () => [...groups.values()].flat().filter((signal) => shown.value.includes(signal.name)).length,
);

const found = computed(() => {
  const words = query.value.trim().toLowerCase();
  const matching = [...groups.values()]
    .flat()
    .filter((signal) => `${signal.label} ${signal.name}`.toLowerCase().includes(words));
  return Map.groupBy(matching, (signal) => signal.node);
});

function show(name: string, on: boolean) {
  const others = shown.value.filter((n) => n !== name);
  shown.value = on ? [...others, name] : others;
}

const { data: formulas } = useFormulas();
const carSignals = computed(() => [...groups.values()].flat().filter((s) => !calculatedOf(s.name)));
const writing = ref(false);
/** The formula being edited, or none for a new one. */
const editing = ref<Formula>();

function write(key?: string) {
  editing.value = formulas.value?.find((formula) => formula.key === key);
  open.value = false;
  writing.value = true;
}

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
          <h3 class="px-2 pt-3 pb-1 text-sm text-faint">{{ node }}</h3>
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
                v-if="calculatedOf(signal.name)"
                :label="`Edit ${signal.label}`"
                size="sm"
                class="hidden group-focus-within:grid group-hover:grid pointer-coarse:grid"
                @click="write(signal.name)"
              >
                <Pencil />
              </UiIconButton>
            </div>
          </TeamFold>
        </template>
        <p v-if="found.size === 0" class="px-2 pt-4 text-sm text-faint">No signal matches</p>
        <UiButton variant="quiet" size="sm" class="mt-2 justify-self-start" @click="write()">
          <Plus />New formula
        </UiButton>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
  <!-- Outside the list, which closes when the editor opens. -->
  <FormulaEditor
    v-model:open="writing"
    :run-id
    :signals="carSignals"
    :formula="editing"
    @saved="show($event, true)"
  />
</template>
