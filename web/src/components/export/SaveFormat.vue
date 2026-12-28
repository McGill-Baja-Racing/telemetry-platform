<script setup lang="ts">
import { ref, watch } from "vue";
import { useFailure } from "../../api.ts";
import { teamOptions } from "../../navigation.ts";
import { useRunViews } from "../run/views.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiFormActions from "../ui/UiFormActions.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiSelect from "../ui/UiSelect.vue";
import UiTextField from "../ui/UiTextField.vue";
import { useDeleteFormat, useSaveFormat } from "./formats.ts";
import type { Sheet } from "./sheet.ts";

/**
 * Saves the columns and rows of `sheet` as a format for everyone: a new one, or over the saved
 * format `id`, which can be renamed or deleted here too. Emits `saved` with its id.
 */
const { sheet, id } = defineProps<{ sheet: Sheet; id?: number }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ saved: [id: number]; deleted: [] }>();

const { team: myTeam } = useRunViews();
const name = ref("");
const team = ref("");
const save = useSaveFormat();
const remove = useDeleteFormat();
const error = useFailure(save.error, remove.error);
watch(open, (opening) => {
  if (!opening) return;
  save.reset();
  remove.reset();
  name.value = id === undefined ? "" : sheet.name;
  team.value = (id !== undefined && sheet.team) || myTeam.value;
});

function submit() {
  const { columns, rows } = sheet;
  save.mutate(
    { id, name: name.value, team: team.value, columns, rows },
    {
      onSuccess: (format) => {
        open.value = false;
        emit("saved", format.id);
      },
    },
  );
}

function deleteFormat() {
  remove.mutate(id as number, {
    onSuccess: () => {
      open.value = false;
      emit("deleted");
    },
  });
}
</script>

<template>
  <UiDialog v-model:open="open" :title="id === undefined ? 'New format' : 'Update format'">
    <form class="grid grid-cols-1 gap-5" @submit.prevent="submit">
      <div class="flex flex-wrap gap-x-5 gap-y-3">
        <UiFormRow label="Name" class="min-w-60 flex-1"><UiTextField v-model="name" take-focus /></UiFormRow>
        <UiFormRow label="Team"><UiSelect v-model="team" :options="teamOptions" /></UiFormRow>
      </div>
      <UiFormActions
        :can-save="name.trim() !== '' && !save.isPending.value"
        :deletable="id !== undefined"
        :error
        @cancel="open = false"
        @delete="deleteFormat"
      />
    </form>
  </UiDialog>
</template>
