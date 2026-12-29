<script setup lang="ts">
import { ref } from "vue";
import { useRenameLog } from "../shell/car.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiForm from "../ui/UiForm.vue";
import LogNameField from "./LogNameField.vue";
import { logName, logTitle } from "./logName.ts";

const { file } = defineProps<{ file: string }>();
const emit = defineEmits<{ close: [] }>();

const typed = ref(logTitle(file));
const rename = useRenameLog();

const save = () =>
  rename.mutate({ file, name: logName(typed.value) }, { onSuccess: () => emit("close") });
</script>

<template>
  <UiDialog open title="Rename run" @update:open="emit('close')">
    <UiForm :saving="rename" :complete="logName(typed) !== ''" @save="save" @cancel="emit('close')">
      <LogNameField v-model="typed" empty="Letters and digits" take-focus />
    </UiForm>
  </UiDialog>
</template>
