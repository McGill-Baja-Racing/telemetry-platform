<script setup lang="ts">
import { Trash2 } from "@lucide/vue";
import { ref } from "vue";
import UiButton from "./UiButton.vue";

/**
 * The end of a form that saves something the whole club shares: why it failed, Save (the form's
 * submit), Cancel, or `cancelLabel`, and, when `deletable`, Delete, which asks for a second click
 * before it emits.
 */
const {
  canSave,
  cancelLabel = "Cancel",
  deletable = false,
  error,
} = defineProps<{
  canSave: boolean;
  cancelLabel?: string;
  deletable?: boolean;
  error?: string | null;
}>();
const emit = defineEmits<{ cancel: []; delete: [] }>();

const deleting = ref(false);

function onDelete() {
  if (deleting.value) emit("delete");
  deleting.value = true;
}
</script>

<template>
  <div class="grid grid-cols-1 gap-3">
    <p v-if="error" role="alert" class="text-sm text-crit">{{ error }}</p>
    <div class="flex flex-wrap items-center gap-2">
      <UiButton variant="primary" type="submit" :disabled="!canSave">Save</UiButton>
      <UiButton variant="quiet" @click="emit('cancel')">{{ cancelLabel }}</UiButton>
      <UiButton v-if="deletable" variant="quiet" class="ml-auto" @click="onDelete">
        <Trash2 />{{ deleting ? "Delete for everyone" : "Delete" }}
      </UiButton>
    </div>
  </div>
</template>
