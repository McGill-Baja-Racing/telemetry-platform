<script setup lang="ts">
import UiFormRow from "../ui/UiFormRow.vue";
import UiTextField from "../ui/UiTextField.vue";
import { logName } from "./logName.ts";

const { empty, takeFocus } = defineProps<{ empty: string; takeFocus?: boolean }>();
const name = defineModel<string>({ required: true });
</script>

<template>
  <UiFormRow label="Name" :help="logName(name) ? `Saved on the car as ${logName(name)}.bin` : empty">
    <UiTextField v-model="name" :take-focus="takeFocus" />
  </UiFormRow>
</template>
