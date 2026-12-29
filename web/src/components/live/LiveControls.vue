<script setup lang="ts">
import { Pause, Play } from "@lucide/vue";
import type { Signal } from "../../signals.ts";
import RunSignals from "../run/RunSignals.vue";
import { useRunViews } from "../run/views.ts";
import UiButton from "../ui/UiButton.vue";
import UiSegmented from "../ui/UiSegmented.vue";
import UiSelect from "../ui/UiSelect.vue";

const { groups } = defineProps<{ groups: Map<string, Signal[]> }>();
/** In seconds. */
const history = defineModel<string>("history", { required: true });
/** Rows a second. */
const rate = defineModel<string>("rate", { required: true });
const paused = defineModel<boolean>("paused", { required: true });

const { name: viewName, view } = useRunViews();
const seconds = (value: string) => ({ label: `${value} s`, value });
const hertz = (value: string) => ({ label: `${value} Hz`, value });
</script>

<template>
  <div class="flex flex-wrap items-center gap-2.5">
    <div class="flex min-w-60 items-center gap-2.5 max-sm:flex-1">
      <RunSignals v-model:view="viewName" v-model:shown="view.signals" :groups />
    </div>
    <div class="flex flex-wrap items-center gap-2.5 sm:ml-auto">
      <UiSegmented v-model="history" label="History" :options="['10', '30', '60', '120'].map(seconds)" />
      <UiSelect v-model="rate" label="Rate" :options="['1', '5', '10', '20'].map(hertz)" class="@max-4xl:*:first:sr-only" />
      <UiButton shortcut="Space" class="@max-4xl:*:last:hidden" @click="paused = !paused">
        <component :is="paused ? Play : Pause" />
        <span class="grid max-sm:sr-only lg:@max-4xl:sr-only">
          <span class="col-start-1 row-start-1" :class="{ invisible: paused }">Pause</span>
          <span class="col-start-1 row-start-1" :class="{ invisible: !paused }">Resume</span>
        </span>
      </UiButton>
    </div>
  </div>
</template>
