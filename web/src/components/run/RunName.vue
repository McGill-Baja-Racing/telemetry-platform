<script setup lang="ts">
import { Pencil } from "@lucide/vue";
import { parseResponse } from "hono/client";
import { nextTick, ref, useTemplateRef } from "vue";
import { client, errorText, useSend } from "../../api.ts";
import { previewKey } from "../export/formats.ts";
import { logTitle } from "../live/logName.ts";
import UiIconButton from "../ui/UiIconButton.vue";

/**
 * A run's name as a heading that can be edited. It renames the run here only, not the file on the
 * car, so nothing is downloaded again.
 */
const { run, tag } = defineProps<{ run: { id: number; name: string }; tag: "h1" | "h2" }>();

const editing = ref(false);
const name = ref("");
const input = useTemplateRef<HTMLTextAreaElement>("input");
const root = useTemplateRef<HTMLElement>("root");

const { mutate, error, isPending, reset } = useSend(
  (renamed: string) =>
    parseResponse(
      client.api.recordings[":id"].$patch({ param: { id: String(run.id) }, json: { name: renamed } }),
    ),
  // Read again before the field closes, or the old name shows in between.
  ["recordings", "recording", previewKey],
);

async function edit() {
  name.value = logTitle(run.name);
  editing.value = true;
  await nextTick();
  input.value?.select();
}

/** Closed before the focus moves: the blur must not save a name being cancelled. */
function close() {
  const focused = document.activeElement === input.value;
  editing.value = false;
  reset();
  if (focused) root.value?.focus();
}

function save() {
  if (!editing.value || isPending.value) return;
  const renamed = `${logTitle(name.value.trim())}.bin`;
  if (renamed === run.name) close();
  else mutate(renamed, { onSuccess: close });
}
</script>

<template>
  <div ref="root" tabindex="-1" class="grid min-w-0 gap-1 outline-none">
    <div class="flex min-w-0 items-center gap-1">
      <component :is="tag" class="min-w-0 wrap-anywhere">
        <!-- A hidden copy of the text sizes the field, so the name stays where it was. -->
        <span v-if="editing" class="inline-grid max-w-full min-w-8 grid-cols-1">
          <span class="invisible col-start-1 row-start-1 pr-px whitespace-pre-wrap">{{ name }}</span>
          <textarea
            ref="input"
            v-model="name"
            aria-label="Run name"
            rows="1"
            cols="1"
            spellcheck="false"
            autocapitalize="off"
            :readonly="isPending"
            class="col-start-1 row-start-1 -mx-2 -my-1 box-content w-full min-w-0 resize-none overflow-hidden rounded-md bg-selected px-2 py-1 inset-ring inset-ring-line-strong outline-none"
            @keydown.enter.prevent="save"
            @keydown.esc="close"
            @blur="save"
          />
        </span>
        <template v-else>{{ logTitle(run.name) }}</template>
      </component>
      <UiIconButton label="Rename this run" size="sm" :class="{ invisible: editing }" @click="edit">
        <Pencil class="size-3.5" />
      </UiIconButton>
    </div>
    <span v-if="error" role="alert" class="text-sm text-crit">{{ errorText(error) }}</span>
  </div>
</template>
