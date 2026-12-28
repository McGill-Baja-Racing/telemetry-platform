<script setup lang="ts">
import { ChevronRight, Search } from "@lucide/vue";
import { refDebounced } from "@vueuse/core";
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import NoteThread from "../components/notes/NoteThread.vue";
import { momentLabel, type Note, noteLink, useNotes } from "../components/notes/notes.ts";
import { formatStarted, isToldByStart, runLabel } from "../components/run/run.ts";
import AllCarsButton from "../components/shell/AllCarsButton.vue";
import { ROWS_AT_ONCE } from "../components/ui/table.ts";
import UiLoading from "../components/ui/UiLoading.vue";
import UiMore from "../components/ui/UiMore.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiSelect from "../components/ui/UiSelect.vue";
import UiTextField from "../components/ui/UiTextField.vue";
import { useCars } from "../composables/useCars.ts";
import { useQueryParam } from "../composables/useQueryParam.ts";
import { momentFormat } from "../format.ts";
import { teamOptions } from "../navigation.ts";

/** Every run's notes, searched or narrowed to a team. */
const ALL = "all";
const search = useQueryParam("q");
const team = useQueryParam("team", ALL);
const words = refDebounced(computed(() => search.value.trim()), 250);
const { data, error, refetch } = useNotes(() => ({
  ...(words.value && { q: words.value }),
  ...(team.value !== ALL && { team: team.value }),
}));
const { shown: car, isNarrowed, isOfCar } = useCars();
const notes = computed(() => data.value?.filter(({ run }) => isOfCar(run)));

const drawn = ref(ROWS_AT_ONCE);
const filtered = computed(() => search.value !== "" || team.value !== ALL);

function runLine(run: Note["run"]) {
  return isToldByStart(run) ? `Run of ${formatStarted(run)}` : runLabel(run);
}
</script>

<template>
  <UiPage title="Notes">
    <div class="flex flex-wrap items-center gap-2.5">
      <UiTextField v-model="search" type="search" label="Search notes" placeholder="Words or name" class="w-full sm:w-65">
        <Search />
      </UiTextField>
      <UiSelect
        v-model="team"
        label="Team"
        class="w-full sm:w-55"
        :options="[{ label: 'All teams', value: ALL }, ...teamOptions]"
      />
    </div>

    <UiLoading v-if="error || !notes" what="the notes" :error @retry="refetch()" />
    <p v-else-if="notes.length === 0" class="text-faint">
      {{ filtered ? "No note matches" : "No notes yet" }}{{ isNarrowed ? ` for ${car?.name}` : "" }}
      <AllCarsButton />
    </p>
    <ul v-else class="relative grid max-w-3xl grid-cols-1 divide-y divide-line border-y border-line">
      <li v-for="note in notes.slice(0, drawn)" :key="note.id" class="py-4">
        <NoteThread :note open :when="momentFormat.format(Date.parse(note.createdAt))">
          <RouterLink
            :to="noteLink(note)"
            class="mt-1 flex max-w-full min-w-0 items-center gap-1 justify-self-start text-sm text-muted hover:text-fg pointer-coarse:py-2"
          >
            <span class="min-w-0 truncate">{{ runLine(note.run) }}</span>
            <span v-if="note.at !== null" class="num ml-2 whitespace-nowrap">{{ momentLabel(note.at) }}</span>
            <ChevronRight class="size-3.5 flex-none" />
          </RouterLink>
        </NoteThread>
      </li>
      <UiMore v-model="drawn" :total="notes.length" />
    </ul>
  </UiPage>
</template>
