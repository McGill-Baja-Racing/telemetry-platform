<script setup lang="ts">
import { ref } from "vue";
import { useRunViews } from "../run/views.ts";
import TeamField from "../teams/TeamField.vue";
import UiDialog from "../ui/UiDialog.vue";
import UiForm from "../ui/UiForm.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiTextField from "../ui/UiTextField.vue";
import { useDeleteFormat, useSaveFormat } from "./formats.ts";
import type { Sheet } from "./sheet.ts";

const { sheet, id } = defineProps<{ sheet: Sheet; id?: number }>();
const emit = defineEmits<{ close: []; saved: [id: number]; deleted: [] }>();

const { team: myTeam } = useRunViews();
const name = ref(id === undefined ? "" : sheet.name);
const team = ref((id !== undefined && sheet.team) || myTeam.value);
const save = useSaveFormat();
const remove = useDeleteFormat();

function submit() {
  const { columns, rows } = sheet;
  save.mutate(
    { id, name: name.value, team: team.value, columns, rows },
    { onSuccess: (format) => emit("saved", format.id) },
  );
}
</script>

<template>
  <UiDialog open :title="id === undefined ? 'New format' : 'Update format'" @update:open="emit('close')">
    <UiForm
      :saving="save"
      :removing="remove"
      :complete="name.trim() !== ''"
      :deletable="id !== undefined"
      @save="submit"
      @cancel="emit('close')"
      @delete="remove.mutate(id as number, { onSuccess: () => emit('deleted') })"
    >
      <div class="flex flex-wrap gap-x-5 gap-y-3">
        <UiFormRow label="Name" class="min-w-60 flex-1"><UiTextField v-model="name" take-focus /></UiFormRow>
        <TeamField v-model="team" />
      </div>
    </UiForm>
  </UiDialog>
</template>
