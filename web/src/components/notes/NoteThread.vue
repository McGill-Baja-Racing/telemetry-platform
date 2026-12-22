<script setup lang="ts">
import { Pencil, Reply as ReplyIcon } from "@lucide/vue";
import { computed, ref } from "vue";
import { momentFormat } from "../../format.ts";
import { teamNamed } from "../../navigation.ts";
import UiButton from "../ui/UiButton.vue";
import UiDialog from "../ui/UiDialog.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiTag from "../ui/UiTag.vue";
import NoteForm from "./NoteForm.vue";
import type { Note, Reply } from "./notes.ts";

/**
 * A note: who wrote it, their team, `when` and its text. `open`, it shows its replies and takes
 * one, and each can be edited. `pickable` makes the note a button that emits `pick`. The default
 * slot goes under its text.
 */
const { note, when, open, pickable } = defineProps<{
  note: Note;
  when: string;
  open?: boolean;
  pickable?: boolean;
}>();
const emit = defineEmits<{ pick: [] }>();

const replying = ref(false);
const edited = ref<Reply>();

/** The note, then its replies when open. */
const messages = computed(() => [
  { ...note, when },
  ...(open ? note.replies : []).map((reply) => ({
    ...reply,
    when: momentFormat.format(Date.parse(reply.createdAt)),
  })),
]);

const replies = computed(() => {
  const count = note.replies.length;
  return count === 1 ? "1 reply" : `${count} replies`;
});
</script>

<template>
  <article class="grid grid-cols-1 gap-3">
    <div
      v-for="(message, index) in messages"
      :key="message.id"
      class="flex items-start gap-1"
      :class="{ 'pl-4': index > 0 }"
    >
      <component
        :is="pickable && index === 0 ? 'button' : 'div'"
        :type="pickable && index === 0 ? 'button' : undefined"
        class="grid min-w-0 flex-1 grid-cols-1 gap-1 text-left"
        :class="{ 'cursor-pointer': pickable && index === 0 }"
        @click="index === 0 && emit('pick')"
      >
        <span class="flex items-center gap-2">
          <b class="min-w-0 truncate font-semibold">{{ message.author }}</b>
          <UiTag :color="teamNamed(message.team)?.color">{{ message.team }}</UiTag>
          <span class="num ml-auto text-sm whitespace-nowrap text-faint">{{ message.when }}</span>
        </span>
        <span class="whitespace-pre-wrap wrap-anywhere" :class="{ 'line-clamp-2': !open }">{{ message.text }}</span>
        <span v-if="!open && note.replies.length" class="text-sm text-faint">{{ replies }}</span>
        <slot v-if="index === 0" />
      </component>
      <UiIconButton v-if="open" label="Edit" size="sm" class="-mt-0.5 -mr-1.5" @click="edited = message">
        <Pencil class="size-3.5" />
      </UiIconButton>
    </div>
    <!-- A reply stays while it is written, even when another note opens. -->
    <NoteForm v-if="replying" class="pl-4" :target="{ replyTo: note.id }" @done="replying = false" />
    <UiButton v-else-if="open" variant="quiet" size="sm" class="-ml-2.5 justify-self-start" @click="replying = true">
      <ReplyIcon />Reply
    </UiButton>
    <UiDialog
      v-if="edited"
      open
      :title="edited.replyTo === null ? 'Edit note' : 'Edit reply'"
      @update:open="edited = undefined"
    >
      <NoteForm :target="{ edit: edited }" @done="edited = undefined" />
    </UiDialog>
  </article>
</template>
