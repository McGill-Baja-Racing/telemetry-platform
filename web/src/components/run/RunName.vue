<script setup lang="ts">
import { Pencil } from "@lucide/vue";
import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { nextTick, ref, useTemplateRef } from "vue";
import { client } from "../../api.ts";
import UiIconButton from "../ui/UiIconButton.vue";

/**
 * A run's name as a heading, with a pencil that turns it into a field: Enter or clicking away
 * saves, Escape cancels. Only the name here changes, not the file on the car: the collector knows
 * that file by its own records, so nothing is downloaded again.
 */
const { run, tag } = defineProps<{ run: { id: number; name: string }; tag: "h1" | "h2" }>();

const editing = ref(false);
const name = ref("");
const input = useTemplateRef<HTMLTextAreaElement>("input");
const root = useTemplateRef<HTMLElement>("root");
const queryClient = useQueryClient();

const { mutate, error, isPending, reset } = useMutation({
  mutationFn: async (renamed: string) => {
    const response = await client.api.recordings[":id"].$patch({
      param: { id: String(run.id) },
      json: { name: renamed },
    });
    const body = await response.json();
    if (!("error" in body)) return;
    throw new Error(typeof body.error === "string" ? body.error : "The run was not renamed.");
  },
  // The runs are read again before the field closes, so the old name never shows in between.
  onSuccess: async () => {
    const keys = ["recordings", "recording"];
    await Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    close();
  },
});

/** Opens with the name selected up to `.bin`, as a file manager does. */
async function edit() {
  name.value = run.name;
  editing.value = true;
  await nextTick();
  input.value?.focus();
  input.value?.setSelectionRange(0, run.name.replace(/\.bin$/, "").length);
}

/**
 * When the field had the focus, it stays here, so that Tab goes on from the name. The field is
 * closed first: moving the focus blurs it, which must not save a name being cancelled.
 */
function close() {
  const focused = document.activeElement === input.value;
  editing.value = false;
  reset();
  if (focused) root.value?.focus();
}

function save() {
  if (!editing.value || isPending.value) return;
  const typed = name.value.trim();
  const renamed = typed.endsWith(".bin") ? typed : `${typed}.bin`;
  if (renamed === run.name) close();
  else mutate(renamed);
}
</script>

<template>
  <div ref="root" tabindex="-1" class="grid min-w-0 gap-1 outline-none">
    <!-- The pencil keeps its place while editing, so a long name wraps where it did. -->
    <div class="flex min-w-0 items-center gap-1">
      <component :is="tag" class="min-w-0 wrap-anywhere">
        <!--
          The field is the size of the name: a hidden copy of the text, wrapped the same way, gives
          it its width and lines. Its padding is taken back by margins, so the name stays exactly
          where it was.
        -->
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
        <template v-else>{{ run.name }}</template>
      </component>
      <UiIconButton label="Rename this run" size="sm" :class="{ invisible: editing }" @click="edit">
        <Pencil class="size-3.5" />
      </UiIconButton>
    </div>
    <span v-if="error" role="alert" class="text-sm text-crit">{{ error.message }}</span>
  </div>
</template>
