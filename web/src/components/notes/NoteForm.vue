<script setup lang="ts">
import { computed, ref } from "vue";
import { useMyName } from "../../composables/useMyName.ts";
import { countOf, formatClock } from "../../format.ts";
import { useRunViews } from "../run/views.ts";
import TeamField from "../teams/TeamField.vue";
import UiForm from "../ui/UiForm.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiSegmented from "../ui/UiSegmented.vue";
import UiTextField from "../ui/UiTextField.vue";
import { type NoteDraft, type Reply, useDeleteNote, useSaveNote } from "./notes.ts";

/** `done` has no id once deleted or given up. */
const { target } = defineProps<{
  target:
    | { runId: number; at: number }
    | { replyTo: number }
    /** `replies` counts those that are deleted with the note. */
    | { edit: Reply; replies?: number }
    | { mark: number };
}>();
const emit = defineEmits<{ done: [id?: number] }>();

const edited = "edit" in target ? target.edit : undefined;
/** 0 is where the cursor waits before anyone points at a chart: no moment was chosen. */
const moment = "runId" in target ? target.at || null : (edited?.at ?? null);
const replies = "edit" in target ? target.replies : undefined;
const isReply = "replyTo" in target;
const saveLabel = "runId" in target ? "Add note" : isReply ? "Reply" : undefined;
const myName = useMyName();
const { team: myTeam } = useRunViews();
const text = ref(edited?.text ?? "");
const author = ref(edited?.author ?? myName.value);
const team = ref(edited?.team ?? myTeam.value);
const about = ref<"moment" | "run">("moment");

const save = useSaveNote();
const remove = useDeleteNote();
const isMark = "mark" in target;
const complete = computed(
  () => author.value.trim() !== "" && (isMark || text.value.trim() !== ""),
);

function draft(): NoteDraft {
  const written = { text: text.value, team: team.value, author: author.value };
  if ("mark" in target) return { ...written, text: text.value.trim() || undefined, ...target };
  const at = about.value === "moment" ? moment : null;
  if ("edit" in target) return { ...written, id: target.edit.id, at };
  if ("replyTo" in target) return { ...written, replyTo: target.replyTo };
  return { ...written, runId: target.runId, at };
}

function submit() {
  save.mutate(draft(), {
    onSuccess: (saved) => {
      if (!edited) myName.value = saved.author;
      emit("done", saved.id);
    },
  });
}

function onEnter(event: KeyboardEvent) {
  if (matchMedia("(pointer: coarse)").matches) return;
  event.preventDefault();
  (event.target as HTMLTextAreaElement).form?.requestSubmit();
}

function deleteEdited() {
  if (edited) remove.mutate(edited.id, { onSuccess: () => emit("done") });
}
</script>

<template>
  <UiForm
    :saving="save"
    :removing="remove"
    :complete
    :save-label="saveLabel"
    :cancel-label="isMark ? 'Skip' : undefined"
    :deletable="edited !== undefined"
    :delete-label="replies ? `Delete with ${countOf(replies, 'reply', 'replies')}` : undefined"
    @save="submit"
    @cancel="emit('done')"
    @delete="deleteEdited"
  >
    <UiSegmented
      v-if="moment !== null"
      v-model="about"
      label="What the note is about"
      class="justify-self-start"
      :options="[
        { label: `At ${formatClock(moment, false)}`, value: 'moment' },
        { label: 'Whole run', value: 'run' },
      ]"
    />
    <UiTextField
      v-model="text"
      multiline
      take-focus
      label="Text"
      :placeholder="isReply ? 'Your reply' : 'What did you see?'"
      @keydown.enter.exact="onEnter"
    />
    <div class="grid grid-cols-2 gap-3">
      <UiFormRow label="Your name"><UiTextField v-model="author" /></UiFormRow>
      <TeamField v-model="team" />
    </div>
  </UiForm>
</template>
