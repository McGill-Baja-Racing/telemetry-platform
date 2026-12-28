<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { computed, ref, useTemplateRef } from "vue";
import { type Car, useCars } from "../../composables/useCars.ts";
import { localDay } from "../../format.ts";
import type { MenuItem } from "../ui/types.ts";
import UiMenu from "../ui/UiMenu.vue";
import CarEditor from "./CarEditor.vue";
import CarNumber from "./CarNumber.vue";

/** The car whose runs the app shows. It opens to pick another one, edit it or start the next. */
const { size } = defineProps<{ size?: "sm" | "md" }>();

const { cars, picked, shown, isSaved } = useCars();
const editing = ref<Car>();
const button = useTemplateRef("button");
/** Set until the menu has closed, since a closing menu moves the focus. */
let toEdit: Car | undefined;

const items = computed((): MenuItem[] => {
  const car = shown.value;
  const list = cars.value.toReversed().map(
    (each): MenuItem => ({
      label: each.name,
      hint: each.number,
      checked: each === car,
      select: () => {
        picked.value = each.id;
      },
    }),
  );
  const all = {
    label: "All cars",
    checked: !car,
    select: () => {
      picked.value = "all";
    },
  };
  return [
    ...(list.length > 1 ? [...list, all, "separator" as const] : []),
    ...(car ? [{ label: `Edit ${car.name}`, select: () => edit(car) }] : []),
    { label: "New car", select: () => edit({ number: "", name: "", since: localDay(Date.now()) }) },
  ];
});

function edit(car: Car) {
  toEdit = car;
}

function onClosed(event: Event) {
  if (!toEdit) return;
  event.preventDefault();
  // Where the dialog gives the focus back when it closes.
  button.value?.focus();
  editing.value = toEdit;
  toEdit = undefined;
}
</script>

<template>
  <UiMenu :items @closed="onClosed">
    <button
      ref="button"
      type="button"
      :disabled="!isSaved"
      class="flex min-w-0 cursor-pointer items-center inset-ring inset-ring-line-strong transition-colors not-disabled:hover:bg-hover disabled:cursor-default"
      :class="size === 'sm' ? 'gap-2 rounded-full py-1 pr-2.5 pl-3 pointer-coarse:h-9' : 'h-10.25 gap-2.5 rounded-lg px-2.5'"
    >
      <CarNumber v-if="shown?.number" :size>{{ shown.number }}</CarNumber>
      <b class="truncate font-semibold">{{ shown?.name ?? (cars.length ? "All cars" : "") }}</b>
      <ChevronDown v-if="isSaved" class="ml-auto size-3.5 flex-none text-faint" />
    </button>
  </UiMenu>
  <CarEditor v-model="editing" />
</template>
