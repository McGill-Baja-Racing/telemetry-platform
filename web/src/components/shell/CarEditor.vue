<script setup lang="ts">
import { ref } from "vue";
import { type Car, useCars, useDeleteCar, useSaveCar } from "../../composables/useCars.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiForm from "../ui/UiForm.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiTextField from "../ui/UiTextField.vue";

const { car } = defineProps<{ car: Car }>();
const emit = defineEmits<{ close: [] }>();

const { cars, picked } = useCars();
const draft = ref({ ...car });
const isNew = car.id === undefined;
const save = useSaveCar();
const remove = useDeleteCar();

function showCarInUse() {
  picked.value = undefined;
  emit("close");
}

function submit() {
  save.mutate(draft.value, { onSuccess: isNew ? showCarInUse : () => emit("close") });
}
</script>

<template>
  <UiDialog open :title="isNew ? 'New car' : 'Edit car'" @update:open="emit('close')">
    <UiForm
      :saving="save"
      :removing="remove"
      :complete="draft.name.trim() !== '' && draft.since !== ''"
      :deletable="!isNew && cars.length > 1"
      @save="submit"
      @cancel="emit('close')"
      @delete="remove.mutate(car.id as number, { onSuccess: showCarInUse })"
    >
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-6">
        <UiFormRow label="Name" class="sm:col-span-3">
          <UiTextField v-model="draft.name" take-focus />
        </UiFormRow>
        <UiFormRow label="Number" class="sm:col-span-1">
          <UiTextField v-model="draft.number" />
        </UiFormRow>
        <UiFormRow label="In use from" class="sm:col-span-2">
          <UiTextField v-model="draft.since" type="date" />
        </UiFormRow>
      </div>
    </UiForm>
  </UiDialog>
</template>
