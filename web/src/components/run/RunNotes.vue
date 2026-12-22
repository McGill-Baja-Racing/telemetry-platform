<script setup lang="ts">
import NoteThread from "../notes/NoteThread.vue";
import { momentLabel, type Note } from "../notes/notes.ts";
import UiSection from "../ui/UiSection.vue";

/** The notes of a run: picking one emits `pick`, and the one of `openId` shows in full. */
const { notes, openId } = defineProps<{ notes: Note[]; openId?: number }>();
const emit = defineEmits<{ pick: [note: Note] }>();
</script>

<template>
  <UiSection title="Notes">
    <!-- Beside the charts, the list scrolls on its own, or it would hide its end below the screen. -->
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
