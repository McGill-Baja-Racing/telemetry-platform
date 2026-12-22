<script setup lang="ts">
import { CircleDot } from "@lucide/vue";
import { ref } from "vue";
import { useFailure } from "../../api.ts";
import { useCar, useStart } from "../shell/car.ts";
import UiButton from "../ui/UiButton.vue";
import LogNameField from "./LogNameField.vue";
import { logName } from "./logName.ts";

/** Starts a recording on the car, with a name or without, and says why the car refused. */
const { takeFocus } = defineProps<{ takeFocus?: boolean }>();
const emit = defineEmits<{ started: [] }>();
const name = ref("");
const { state } = useCar();
const { mutate, error } = useStart();
const failure = useFailure(error);

const start = () => mutate(logName(name.value), { onSuccess: () => emit("started") });
</script>

<template>
  <form class="grid grid-cols-1 gap-5" @submit.prevent="start">
    <LogNameField v-model="name" empty="Optional, the date and time by default" :take-focus="takeFocus" />
    <p v-if="failure" role="alert" class="text-sm text-crit">{{ failure }}</p>
    <UiButton type="submit" variant="live" class="justify-self-start" :disabled="state === 'starting'">
      <CircleDot />{{ state === "starting" ? "Starting" : "Start recording" }}
    </UiButton>
  </form>
</template>
