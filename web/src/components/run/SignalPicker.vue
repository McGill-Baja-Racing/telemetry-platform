<script setup lang="ts">
import { Search } from "@lucide/vue";
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { computed, ref } from "vue";
import { withItem } from "../../lists.ts";
import { matches } from "../../search.ts";
import { allOf, calculatedOf, pickedOf, type Signal } from "../../signals.ts";
import TeamFold from "../shell/TeamFold.vue";
import UiPickerButton from "../ui/UiPickerButton.vue";
import UiSignalToggle from "../ui/UiSignalToggle.vue";
import UiTextField from "../ui/UiTextField.vue";

/** The "Signals" button and its list, to search the signals and pick the ones to show. */
const { groups } = defineProps<{ groups: Map<string, Signal[]> }>();
/** The names of the signals shown. */
const shown = defineModel<string[]>("shown", { required: true });
const open = defineModel<boolean>("open", { default: false });
defineSlots<{
  /** Beside a node's heading, given its listed signals. The heading's row is a `group`. */
  node?: (props: { list: Signal[] }) => unknown;
  /** Beside a signal's toggle, in a `group` too. */
  signal?: (props: { signal: Signal }) => unknown;
  /** Under the list. */
  footer?: () => unknown;
}>();

const query = ref("");
const all = computed(() => allOf(groups));
const count = computed(() => pickedOf(all.value, shown.value).length);

const found = computed(() => {
  const matching = all.value.filter((signal) => matches(`${signal.label} ${signal.name}`, query.value.trim()));
  return Map.groupBy(matching, (signal) => signal.node);
});

function show(name: string, on: boolean) {
  shown.value = withItem(shown.value, name, on);
}

function showFirst() {
  const first = [...found.value.values()].flat().find((signal) => !shown.value.includes(signal.name));
  if (first) show(first.name, true);
  query.value = "";
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <UiPickerButton label="Signals"><span class="num">{{ count }}</span></UiPickerButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="end"
        :side-offset="6"
        :collision-padding="8"
        aria-label="Signals"
        class="popover grid max-h-(--reka-popover-content-available-height) w-72 origin-(--reka-popover-content-transform-origin) grid-cols-1 gap-0.5 overflow-y-auto p-2"
      >
        <UiTextField v-model="query" type="search" label="Find a signal" placeholder="Find a signal" @keydown.enter="showFirst">
          <Search />
        </UiTextField>
        <template v-for="[node, list] in found" :key="node">
          <div class="group flex min-w-0 items-center pt-2">
            <h3 class="min-w-0 flex-1 truncate px-2 text-sm text-faint">{{ node }}</h3>
            <slot name="node" :list />
          </div>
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
              <slot name="signal" :signal />
            </div>
          </TeamFold>
        </template>
        <p v-if="found.size === 0" class="px-2 pt-4 text-sm text-faint">No signal matches</p>
        <slot name="footer" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
