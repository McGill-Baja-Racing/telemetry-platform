<script setup lang="ts">
import { Archive, ArchiveRestore, Download, GitCompare, Undo2, X } from "@lucide/vue";
import { computed, ref } from "vue";
import { useFailure } from "../../api.ts";
import { onLetter } from "../../composables/onLetter.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import { useArchive } from "./queries.ts";

/**
 * What to do with the runs ticked in a list, by id, over the bottom of the page: compare two, export
 * them or archive them (A), and bring them back from the `archived` ones. Then what was done, to
 * undo (Z).
 */
const { list } = defineProps<{ list: "current" | "short" | "archived" }>();
const selected = defineModel<number[]>({ required: true });

const compareLink = computed(() =>
  selected.value.length === 2 ? `/compare?runs=${selected.value.join(",")}` : undefined,
);

const { mutate, isPending, error } = useArchive();
const failure = useFailure(error);
const done = ref<{ runs: number[]; archived: boolean }>();

function archive() {
  if (selected.value.length === 0 || isPending.value) return;
  const change = { runs: selected.value, archived: list !== "archived" };
  mutate(change, {
    onSuccess: () => {
      done.value = change;
      selected.value = [];
    },
  });
}

function undo() {
  if (!done.value || selected.value.length > 0 || isPending.value) return;
  const { runs, archived } = done.value;
  mutate({ runs, archived: !archived }, { onSuccess: clear });
}

function clear() {
  selected.value = [];
  done.value = undefined;
}

onLetter("a", archive);
onLetter("z", undo);

const count = (runs: number[]) => (runs.length === 1 ? "1 run" : `${runs.length} runs`);
</script>

<template>
  <div v-if="selected.length || done" class="pointer-events-none sticky bottom-4 mb-4 flex justify-center px-4">
    <div class="pointer-events-auto flex animate-pop-in flex-wrap items-center gap-2 rounded-2xl bg-popover py-1.5 pr-1.5 pl-4 shadow-popover">
      <b class="mr-1.5 font-semibold whitespace-nowrap" role="status">
        <template v-if="selected.length">{{ count(selected) }} selected</template>
        <template v-else-if="done">{{ count(done.runs) }} {{ done.archived ? "archived" : "restored" }}</template>
      </b>
      <span v-if="failure" role="alert" class="text-crit">{{ failure }}</span>
      <template v-if="selected.length">
        <template v-if="list === 'current'">
          <UiButton
            variant="primary"
            :to="compareLink"
            :disabled="!compareLink"
            :title="compareLink ? undefined : 'Compare takes two runs'"
          >
            <GitCompare />Compare
          </UiButton>
          <UiButton :to="{ path: '/export', query: { runs: selected.join(',') } }"><Download />Export</UiButton>
        </template>
        <UiButton :variant="list === 'current' ? 'default' : 'primary'" shortcut="A" :disabled="isPending" @click="archive">
          <template v-if="list === 'archived'"><ArchiveRestore />Restore</template>
          <template v-else><Archive />Archive</template>
        </UiButton>
      </template>
      <UiButton v-else shortcut="Z" :disabled="isPending" @click="undo"><Undo2 />Undo</UiButton>
      <UiIconButton :label="selected.length ? 'Clear selection' : 'Dismiss'" @click="clear"><X /></UiIconButton>
    </div>
  </div>
</template>
