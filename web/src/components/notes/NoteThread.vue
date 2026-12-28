<script setup lang="ts">
import { Pencil, Reply as ReplyIcon } from "@lucide/vue";
import { computed, nextTick, ref, useTemplateRef } from "vue";
import { countOf, momentFormat } from "../../format.ts";
import { teamNamed } from "../../navigation.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiTag from "../ui/UiTag.vue";
import NoteForm from "./NoteForm.vue";
import type { Note, Reply } from "./notes.ts";

/**
 * A note with its author, team and `when`. `open` shows its replies and takes one; `pickable` makes
 * it a button that emits `pick`.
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
const replyForm = useTemplateRef("replyForm");
let replyButton: HTMLElement;

async function reply({ currentTarget }: MouseEvent) {
  replyButton = currentTarget as HTMLElement;
  replying.value = true;
  await nextTick();
  // It opens under the last reply, which can be below the screen.
  replyForm.value?.$el.scrollIntoView({ block: "nearest" });
}

function closeReply() {
  replying.value = false;
  replyButton.focus();
}

const messages = computed(() => [
  { ...note, when },
  ...(open ? note.replies : []).map((reply) => ({
    ...reply,
    when: momentFormat.format(Date.parse(reply.createdAt)),
  })),
]);
</script>

<template>
  <article class="@container grid grid-cols-1 gap-3">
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
        <span v-if="!open && note.replies.length" class="text-sm text-faint">{{ countOf(note.replies.length, "reply", "replies") }}</span>
        <slot v-if="index === 0" />
      </component>
      <!-- Where it is narrow Reply goes under Edit, so that the text keeps its width. -->
      <div v-if="open" class="-mt-0.5 -mr-1.5 flex flex-col-reverse @md:flex-row">
        <!-- A reply keeps the place of this button, unseen, so that the times stay in one column. -->
        <UiIconButton
          label="Reply"
          size="sm"
          :class="{ 'invisible @max-md:hidden': index > 0 }"
          @click="reply"
        >
          <ReplyIcon class="size-3.5" />
        </UiIconButton>
        <UiIconButton label="Edit" size="sm" @click="edited = message">
          <Pencil class="size-3.5" />
        </UiIconButton>
      </div>
    </div>
    <NoteForm v-if="replying" ref="replyForm" class="scroll-mb-4 pl-4" :target="{ replyTo: note.id }" @done="closeReply" />
    <UiDialog
      v-if="edited"
      open
      :title="edited.replyTo === null ? 'Edit note' : 'Edit reply'"
      @update:open="edited = undefined"
    >
      <NoteForm
        :target="{ edit: edited, replies: edited.replyTo === null ? note.replies.length : 0 }"
        @done="edited = undefined"
      />
    </UiDialog>
  </article>
</template>
