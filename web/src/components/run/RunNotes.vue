<script setup lang="ts">
import NoteThread from "../notes/NoteThread.vue";
import { momentLabel, type Note } from "../notes/notes.ts";
import UiSection from "../ui/UiSection.vue";

const { notes, openId } = defineProps<{ notes: Note[]; openId?: number }>();
const emit = defineEmits<{ pick: [note: Note] }>();
</script>

<template>
  <UiSection title="Notes">
    <ul class="grid grid-cols-1 divide-y divide-line @4xl:max-h-80 @4xl:overflow-y-auto @4xl:pr-2">
      <li v-for="note in notes" :id="`note-${note.id}`" :key="note.id" class="py-3 first:pt-0">
        <NoteThread
          :note
          pickable
          :open="note.id === openId"
          :when="momentLabel(note.at)"
          @pick="emit('pick', note)"
        />
      </li>
    </ul>
  </UiSection>
</template>
