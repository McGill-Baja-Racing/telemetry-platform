<script setup lang="ts">
import { computed, ref } from "vue";
import { useFailure } from "../../api.ts";
import { useMyName } from "../../composables/useMyName.ts";
import { formatClock } from "../../format.ts";
import { teamOptions } from "../../navigation.ts";
import { useRunViews } from "../run/views.ts";
import UiFormActions from "../ui/UiFormActions.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiSegmented from "../ui/UiSegmented.vue";
import UiSelect from "../ui/UiSelect.vue";
import UiTextField from "../ui/UiTextField.vue";
import { type NoteDraft, type Reply, useDeleteNote, useSaveNote } from "./notes.ts";

/**
 * Writes a note at a moment of a run or a reply to a note, edits one of them, or says something
 * about a moment marked on the car, which is saved already. Emits `done` once saved, deleted or
 * given up, with the id of what was saved.
 */
const { target } = defineProps<{
  target: { runId: number; at: number } | { replyTo: number } | { edit: Reply } | { mark: number };
}>();
const emit = defineEmits<{ done: [id?: number] }>();

const edited = "edit" in target ? target.edit : undefined;
/** The moment it can be about; a note on the whole run and a reply have none. */
const moment = "runId" in target ? target.at : (edited?.at ?? null);
const myName = useMyName();
const { team: myTeam } = useRunViews();
const text = ref(edited?.text ?? "");
const author = ref(edited?.author ?? myName.value);
const team = ref(edited?.team ?? myTeam.value);
const about = ref<"moment" | "run">("moment");

const save = useSaveNote();
const remove = useDeleteNote();
const error = useFailure(save.error, remove.error);
const isMark = "mark" in target;
/** A mark can be given a name and a team without a word. */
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
  if (!complete.value || save.isPending.value) return;
  save.mutate(draft(), {
    onSuccess: (saved) => {
      if (!edited) myName.value = saved.author;
      emit("done", saved.id);
    },
  });
}

/** Enter saves and Shift+Enter makes a line, except on a touch keyboard, which has no Shift. */
function onEnter(event: KeyboardEvent) {
  if (matchMedia("(pointer: coarse)").matches) return;
  event.preventDefault();
  submit();
}

function deleteEdited() {
  if (edited) remove.mutate(edited.id, { onSuccess: () => emit("done") });
}
</script>

<template>
  <form class="grid grid-cols-1 gap-4" @submit.prevent="submit">
    <UiSegmented
      v-if="moment !== null"
      v-model="about"
      label="What the note is about"
      class="justify-self-start"
      :options="[
        { label: `At ${formatClock(moment)}`, value: 'moment' },
        { label: 'Whole run', value: 'run' },
      ]"
    />
    <UiTextField
      v-model="text"
      multiline
      take-focus
      label="Text"
      placeholder="What did you see?"
      @keydown.enter.exact="onEnter"
    />
    <div class="grid grid-cols-2 gap-3">
      <UiFormRow label="Your name"><UiTextField v-model="author" /></UiFormRow>
      <UiFormRow label="Team"><UiSelect v-model="team" :options="teamOptions" /></UiFormRow>
    </div>
    <UiFormActions
      :can-save="complete && !save.isPending.value"
      :cancel-label="isMark ? 'Skip' : undefined"
      :deletable="edited !== undefined"
      :error
      @cancel="emit('done')"
      @delete="deleteEdited"
    />
  </form>
</template>
