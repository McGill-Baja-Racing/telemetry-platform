<script setup lang="ts">
import { ChevronRight, Search } from "@lucide/vue";
import { refDebounced } from "@vueuse/core";
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";
import NoteThread from "../components/notes/NoteThread.vue";
import { momentLabel, noteLink, useNotes } from "../components/notes/notes.ts";
import { runLabel } from "../components/run/run.ts";
import AllCarsButton from "../components/shell/AllCarsButton.vue";
import TeamFold from "../components/shell/TeamFold.vue";
import { ROWS_AT_ONCE } from "../components/ui/table.ts";
import UiLoading from "../components/ui/UiLoading.vue";
import UiMore from "../components/ui/UiMore.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiSelect from "../components/ui/UiSelect.vue";
import UiTextField from "../components/ui/UiTextField.vue";
import { useCars } from "../composables/useCars.ts";
import { useMyTeam } from "../composables/useMyTeam.ts";
import { useQueryParam } from "../composables/useQueryParam.ts";
import { momentFormat } from "../format.ts";
import { teamOptions } from "../navigation.ts";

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
const myTeam = useMyTeam();
/** Other teams' notes only fold in the whole list, and when this team has some to show. */
const unfolded = computed(
  () => filtered.value || !notes.value?.some((note) => note.team === myTeam.value),
);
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
    <div v-else class="grid max-w-3xl grid-cols-1 gap-3">
      <TeamFold v-slot="{ shown }" :items="notes" :team-of="(note) => note.team" :keep="() => unfolded">
        <ul class="relative grid grid-cols-1 divide-y divide-line border-y border-line">
          <li v-for="note in shown.slice(0, drawn)" :key="note.id" class="py-4">
            <NoteThread :note open :when="momentFormat.format(Date.parse(note.createdAt))">
              <RouterLink
                :to="noteLink(note)"
                class="mt-1 flex max-w-full min-w-0 items-center gap-1 justify-self-start text-sm text-muted hover:text-fg pointer-coarse:py-2"
              >
                <span class="min-w-0 truncate">{{ runLabel(note.run) }}</span>
                <span class="num whitespace-nowrap">· {{ momentLabel(note.at) }}</span>
                <ChevronRight class="size-3.5 flex-none" />
              </RouterLink>
            </NoteThread>
          </li>
          <UiMore v-model="drawn" :total="shown.length" />
        </ul>
      </TeamFold>
    </div>
  </UiPage>
</template>
