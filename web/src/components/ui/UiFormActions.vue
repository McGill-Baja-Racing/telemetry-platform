<script setup lang="ts">
import { Trash2 } from "@lucide/vue";
import { ref } from "vue";
import UiButton from "./UiButton.vue";

/**
 * The end of a form that saves something the whole club shares: why it failed, Save, or
 * `saveLabel` (the form's submit), Cancel, or `cancelLabel`, and, when `deletable`, Delete, which
 * asks for a second click, on `deleteLabel`, before it emits.
 */
const {
  canSave,
  saveLabel = "Save",
  cancelLabel = "Cancel",
  deletable = false,
  deleteLabel = "Delete for everyone",
  error,
} = defineProps<{
  canSave: boolean;
  /** What the submit button does, such as "Add note". */
  saveLabel?: string;
  cancelLabel?: string;
  deletable?: boolean;
  /** The words of the second click on Delete: what it removes. */
  deleteLabel?: string;
  error?: string | null;
}>();
const emit = defineEmits<{ cancel: []; delete: [] }>();

const deleting = ref(false);

function onDelete(event: MouseEvent) {
  // The second half of a double-click; a key press has no detail.
  if (event.detail > 1) return;
  if (deleting.value) emit("delete");
  // At rest again, so that another click only arms, and a failed delete shows its error.
  deleting.value = !deleting.value;
}
</script>

<template>
  <div class="grid grid-cols-1 gap-3">
    <p v-if="error" role="alert" class="text-sm text-crit">{{ error }}</p>
    <div class="flex flex-wrap items-center gap-2">
      <UiButton variant="primary" type="submit" :disabled="!canSave">{{ saveLabel }}</UiButton>
      <UiButton variant="quiet" @click="emit('cancel')">{{ cancelLabel }}</UiButton>
      <UiButton v-if="deletable" :variant="deleting ? 'danger' : 'quiet'" class="ml-auto" @click="onDelete">
        <Trash2 />{{ deleting ? deleteLabel : "Delete" }}
      </UiButton>
    </div>
  </div>
</template>
