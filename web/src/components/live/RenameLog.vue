<script setup lang="ts">
import { ref, watch } from "vue";
import { useFailure } from "../../api.ts";
import { useRenameLog } from "../shell/car.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiFormActions from "../ui/UiFormActions.vue";
import LogNameField from "./LogNameField.vue";
import { logName, logTitle } from "./logName.ts";

/** Renames a log on the car. It opens when `file` names one. */
const file = defineModel<string | null>("file", { required: true });
const typed = ref("");
const { mutate, isPending, error, reset } = useRenameLog();
const failure = useFailure(error);

watch(file, (opened) => {
  typed.value = opened ? logTitle(opened) : "";
  reset();
});

function save() {
  const name = logName(typed.value);
  if (!file.value || !name) return;
  const close = () => {
    file.value = null;
  };
  mutate({ file: file.value, name }, { onSuccess: close });
}
</script>

<template>
  <UiDialog :open="file !== null" title="Rename the recording" @update:open="file = null">
    <form class="grid grid-cols-1 gap-5" @submit.prevent="save">
      <LogNameField v-model="typed" empty="Letters and digits" take-focus />
      <UiFormActions :can-save="logName(typed) !== '' && !isPending" :error="failure" @cancel="file = null" />
    </form>
  </UiDialog>
</template>
