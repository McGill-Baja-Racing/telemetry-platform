<script setup lang="ts" generic="T extends string">
import { Check, Search } from "@lucide/vue";
import { useMediaQuery } from "@vueuse/core";
import {
  ListboxContent,
  ListboxFilter,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxItemIndicator,
  ListboxRoot,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from "reka-ui";
import { computed, inject, nextTick, ref, useTemplateRef, watch } from "vue";
import { matches } from "../../search.ts";
import { fieldId } from "./field.ts";
import { groupRows, ROWS_AT_ONCE } from "./table.ts";
import type { Option } from "./types.ts";
import UiMore from "./UiMore.vue";
import UiPickerButton from "./UiPickerButton.vue";

/** Attributes go on the button: Reka's root renders no element. */
defineOptions({ inheritAttrs: false });
const {
  options,
  label,
  placeholder = "",
  searchBy = "Search",
} = defineProps<{
  options: (Option<T> & { group?: string; text?: string })[];
  label?: string;
  placeholder?: string;
  searchBy?: string;
}>();
const model = defineModel<T>();
const id = inject(fieldId, undefined);

const GLANCE = 10;
const searchable = computed(() => options.length > GLANCE);
/** Taking the focus would bring up the keyboard, over the list. */
const touch = useMediaQuery("(pointer: coarse)");

const open = ref(false);
const search = ref("");
/** The rows drawn are the ones around this one: 5,000 runs at once froze the page for 9 s. */
const start = ref(0);
const above = ref(0);
const below = ref(ROWS_AT_ONCE);
const index = computed(() => options.findIndex((option) => option.value === model.value));
const picked = computed(() => options[index.value]);
const found = computed(() =>
  options.filter(({ label, group, aside, text }) =>
    matches([label, group, aside, text].join(" "), search.value),
  ),
);
const groups = computed(() =>
  groupRows(
    found.value.slice(Math.max(start.value - above.value, 0), start.value + below.value),
    undefined,
    ({ group }) => group ?? "",
  ),
);

function drawAround(row: number) {
  start.value = Math.max(row, 0);
  above.value = ROWS_AT_ONCE;
  below.value = ROWS_AT_ONCE;
}
watch(search, () => drawAround(0));
watch(open, () => {
  search.value = "";
  drawAround(index.value);
});

const listbox = useTemplateRef("listbox");
const content = useTemplateRef("content");
watch(above, async () => {
  const list: HTMLElement | undefined = content.value?.$el;
  if (!list) return;
  const fromEnd = list.scrollHeight - list.scrollTop;
  await nextTick();
  list.scrollTop = list.scrollHeight - fromEnd;
});
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <UiPickerButton :id :label v-bind="$attrs">
        <span class="flex-1 truncate text-left" :class="{ 'font-normal text-faint': !picked }">
          {{ picked ? (picked.text ?? picked.label) : placeholder }}
        </span>
      </UiPickerButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="start"
        :side-offset="6"
        :collision-padding="8"
        class="popover max-h-(--reka-popover-content-available-height) max-w-(--reka-popover-content-available-width) min-w-(--reka-popover-trigger-width) origin-(--reka-popover-content-transform-origin)"
        :class="{ 'h-100 w-100': searchable }"
        @open-auto-focus.prevent="listbox?.highlightSelected()"
      >
        <ListboxRoot
          ref="listbox"
          v-model="model"
          selection-behavior="replace"
          highlight-on-hover
          class="flex max-h-[inherit] flex-col"
          :class="{ 'h-full': searchable }"
        >
          <div v-if="searchable" class="flex flex-none items-center gap-2.5 border-b border-line px-4 text-faint">
            <Search />
            <ListboxFilter
              v-model="search"
              :auto-focus="!touch"
              :aria-label="`Search ${label ?? 'the list'}`"
              :placeholder="searchBy"
              class="h-10 w-full min-w-0 bg-transparent text-fg outline-none placeholder:text-faint pointer-coarse:h-12 pointer-coarse:text-lg"
            />
          </div>
          <ListboxContent
            ref="content"
            class="min-h-0 flex-1 overflow-y-auto p-1.5 outline-none"
            :style="{ overflowAnchor: 'none' }"
          >
            <div class="relative">
              <p v-if="found.length === 0" class="px-2.5 py-2 text-faint">Nothing matches “{{ search }}”</p>
              <ListboxGroup v-for="part in groups" :key="`${part.name} ${part.rows[0].value}`">
                <ListboxGroupLabel v-if="part.name" class="px-2.5 pt-3 pb-1.5 text-sm text-faint">
                  {{ part.name }}
                </ListboxGroupLabel>
                <ListboxItem
                  v-for="option in part.rows"
                  :key="option.value"
                  :value="option.value"
                  class="flex h-8 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 outline-none select-none data-highlighted:bg-hover pointer-coarse:h-11"
                  @select="open = false"
                >
                  <span class="flex-1 truncate">{{ option.label }}</span>
                  <span v-if="option.aside" class="num text-sm whitespace-nowrap text-faint">{{ option.aside }}</span>
                  <span class="size-3.5 flex-none"><ListboxItemIndicator><Check class="size-3.5" /></ListboxItemIndicator></span>
                </ListboxItem>
              </ListboxGroup>
              <UiMore v-model="above" :total="start" class="top-0" />
              <UiMore v-model="below" :total="found.length - start" />
            </div>
          </ListboxContent>
        </ListboxRoot>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
