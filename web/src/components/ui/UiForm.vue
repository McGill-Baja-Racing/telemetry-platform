<script setup lang="ts">
import { Trash2 } from "@lucide/vue";
import { computed, type Ref, ref } from "vue";
import { useFailure } from "../../api.ts";
import UiButton from "./UiButton.vue";

type Sending = { isPending: Ref<boolean>; error: Ref<Error | null> };

const {
  saving,
  removing,
  complete = true,
  saveLabel = "Save",
  cancelLabel = "Cancel",
  deletable = false,
  deleteLabel = "Delete for everyone",
} = defineProps<{
  saving: Sending;
  removing?: Sending;
  complete?: boolean;
  saveLabel?: string;
  cancelLabel?: string;
  deletable?: boolean;
  deleteLabel?: string;
}>();
const emit = defineEmits<{ save: []; cancel: []; delete: [] }>();

const canSave = computed(() => complete && !saving.isPending.value);
const error = useFailure(saving.error, ...(removing ? [removing.error] : []));
const deleting = ref(false);

function onDelete(event: MouseEvent) {
  // The second half of a double-click; a key press has no detail.
  if (event.detail > 1) return;
  if (deleting.value) emit("delete");
  deleting.value = !deleting.value;
}
</script>

<template>
  <form class="grid grid-cols-1 gap-5" @submit.prevent="canSave && emit('save')">
    <slot />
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
  </form>
</template>
