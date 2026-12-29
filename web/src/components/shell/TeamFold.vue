<script setup lang="ts" generic="T">
import { computed, ref } from "vue";
import { useMyTeam } from "../../composables/useMyTeam.ts";
import UiButton from "../ui/UiButton.vue";

defineOptions({ inheritAttrs: false });
const { items, teamOf, keep = () => false } = defineProps<{
  items: T[];
  teamOf: (item: T) => string;
  keep?: (item: T) => boolean;
}>();
defineSlots<{ default: (props: { shown: T[] }) => unknown }>();

const myTeam = useMyTeam();
const open = ref(false);
const mine = (item: T) => teamOf(item) === myTeam.value;
const shown = computed(() =>
  items
    .filter((item) => open.value || !myTeam.value || mine(item) || keep(item))
    .toSorted((a, b) => Number(mine(b)) - Number(mine(a))),
);
const folded = computed(() => items.length - shown.value.length);
</script>

<template>
  <slot :shown />
  <UiButton v-if="folded" v-bind="$attrs" variant="quiet" size="sm" class="justify-self-start" @click="open = true">
    Show {{ folded }} from other teams
  </UiButton>
</template>
