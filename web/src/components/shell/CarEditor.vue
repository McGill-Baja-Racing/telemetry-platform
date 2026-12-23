<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useFailure } from "../../api.ts";
import { type Car, useCars, useDeleteCar, useSaveCar } from "../../composables/useCars.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiFormActions from "../ui/UiFormActions.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiTextField from "../ui/UiTextField.vue";

/** Changes the car it is given, or saves it as a new one without an `id`. Closed without a car. */
const car = defineModel<Car>();
const draft = ref<Car>({ number: "", name: "", since: "" });

const { cars, picked } = useCars();
const save = useSaveCar();
const remove = useDeleteCar();
const failure = useFailure(save.error, remove.error);

watch(car, (opened) => {
  if (!opened) return;
  draft.value = { ...opened };
  save.reset();
  remove.reset();
});

const canSave = computed(
  () => draft.value.name.trim() !== "" && draft.value.since !== "" && !save.isPending.value,
);

/** The app goes back to the car in use. */
function done() {
  picked.value = undefined;
  car.value = undefined;
}

function submit() {
  if (!canSave.value) return;
  const isNew = draft.value.id === undefined;
  save.mutate(draft.value, { onSuccess: isNew ? done : () => (car.value = undefined) });
}
</script>

<template>
  <UiDialog :open="car !== undefined" :title="draft.id === undefined ? 'New car' : 'Edit car'" @update:open="car = undefined">
    <form class="grid grid-cols-1 gap-5" @submit.prevent="submit">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-6">
        <UiFormRow label="Name" class="sm:col-span-3">
          <UiTextField v-model="draft.name" :placeholder="`${draft.since.slice(0, 4)} car`" take-focus />
        </UiFormRow>
        <UiFormRow label="Number" class="sm:col-span-1">
          <UiTextField v-model="draft.number" />
        </UiFormRow>
        <UiFormRow label="In use from" class="sm:col-span-2">
          <UiTextField v-model="draft.since" type="date" />
        </UiFormRow>
      </div>
      <UiFormActions
        :can-save="canSave"
        :deletable="draft.id !== undefined && cars.length > 1"
        :error="failure"
        @cancel="car = undefined"
        @delete="remove.mutate(draft.id as number, { onSuccess: done })"
      />
    </form>
  </UiDialog>
</template>
