<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useFailure } from "../../api.ts";
import { useCars } from "../../composables/useCars.ts";
import { useMyName } from "../../composables/useMyName.ts";
import { formatClock, timeFormat } from "../../format.ts";
import { useCardLogs } from "../live/cardLogs.ts";
import { logTitle } from "../live/logName.ts";
import { alertOf } from "../live/problem.ts";
import RenameLog from "../live/RenameLog.vue";
import StartRecording from "../live/StartRecording.vue";
import { useCollector } from "../live/useCollector.ts";
import { whereabouts } from "../live/whereabouts.ts";
import NoteForm from "../notes/NoteForm.vue";
import { useRunViews } from "../run/views.ts";
import UiDialog from "../ui/UiDialog.vue";
import UiStatus from "../ui/UiStatus.vue";
import CarBarFull from "./CarBarFull.vue";
import CarBarSmall from "./CarBarSmall.vue";
import { useCar, useMark, useStop } from "./car.ts";

/** The car at the bottom of every page: its state, the logs coming off it, and its commands. */
const { car, state } = useCar();
const { inUse } = useCars();
const { lastRun } = useCardLogs();
const router = useRouter();
const route = useRoute();
/** The Live page starts and renames runs and opens the last one itself. */
const onLive = computed(() => route.path === "/live");

const { collecting, alert: computerAlert } = useCollector();

const file = computed(() => car.value?.status?.file ?? null);

const situation = computed(() => {
  const { silentSeconds = null, recordingSeconds = null, place } = car.value ?? {};
  const name = file.value && logTitle(file.value);
  switch (state.value) {
    case "starting":
      return "Waiting for GPS time, up to 3 s";
    case "recording":
      // The Live page says it on its map.
      if (place?.stopped && !place.lost && !onLive.value) return whereabouts(place).words;
      return recordingSeconds === null ? name : `${name}, ${formatClock(recordingSeconds, false)}`;
    case "reconnecting":
      return silentSeconds === null
        ? "Still recording"
        : `No data for ${formatClock(silentSeconds, false)}, still recording`;
    case "offline":
      return silentSeconds === null
        ? undefined
        : `Last seen at ${timeFormat.format(Date.now() - silentSeconds * 1000)}`;
    case "idle":
      return name && !onLive.value ? `Last run: ${name}` : undefined;
    default:
      return undefined;
  }
});

const stop = useStop();
const mark = useMark();
const failure = useFailure(stop.error, mark.error);

const detail = computed(() => {
  if (mark.isPending.value) return "Saving the moment";
  return failure.value ?? collecting.value ?? situation.value ?? undefined;
});

const myName = useMyName();
const { team } = useRunViews();
const marked = ref<{ id: number; title: string } | null>(null);
function markMoment() {
  if (mark.isPending.value) return;
  mark.mutate(
    { team: team.value, author: myName.value || undefined },
    {
      onSuccess: ({ id, recordingSeconds }) => {
        const at =
          recordingSeconds === null ? "" : ` at ${formatClock(recordingSeconds, false)}`;
        marked.value = { id, title: `Moment marked${at}` };
      },
    },
  );
}
const starting = ref(false);
const renaming = ref<string | null>(null);
const idleActions = computed(() =>
  onLive.value
    ? {}
    : {
        start: () => (starting.value = true),
        ...(lastRun.value && { open: () => router.push(lastRun.value ?? "") }),
        ...(file.value && { rename: () => (renaming.value = file.value) }),
      },
);
const alert = computed(() => {
  const answering = mark.isPending.value || failure.value;
  if (state.value !== "recording" || answering) return undefined;
  return alertOf(car.value?.problems ?? []);
});
const shared = computed(() => ({
  number: inUse.value?.number ?? "",
  state: state.value,
  detail: detail.value,
  alert: alert.value,
}));
</script>

<template>
  <p v-if="computerAlert" class="px-4.5 py-1.5 text-sm">
    <UiStatus tone="warn">{{ computerAlert }}</UiStatus>
  </p>
  <CarBarSmall class="pt-2 lg:hidden" v-bind="shared" :to="onLive ? undefined : '/live'" @mark="markMoment" />
  <CarBarFull
    class="max-lg:hidden"
    v-bind="shared"
    :warnings="car?.problems.length"
    @stop="stop.mutate()"
    @mark="markMoment"
    @warnings="router.push('/car')"
    v-on="idleActions"
  />
  <UiDialog v-model:open="starting" title="New run">
    <StartRecording take-focus @started="starting = false" />
  </UiDialog>
  <RenameLog v-model:file="renaming" />
  <UiDialog v-if="marked" open :title="marked.title" @update:open="marked = null">
    <NoteForm :target="{ mark: marked.id }" @done="marked = null" />
  </UiDialog>
</template>
