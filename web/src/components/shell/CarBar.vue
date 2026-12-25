<script setup lang="ts">
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { client, signedOut, useFailure } from "../../api.ts";
import { useCars } from "../../composables/useCars.ts";
import { useMyName } from "../../composables/useMyName.ts";
import { formatClock, timeFormat } from "../../format.ts";
import { useCardLogs } from "../live/cardLogs.ts";
import { logTitle } from "../live/logName.ts";
import { alertOf } from "../live/problem.ts";
import RenameLog from "../live/RenameLog.vue";
import StartRecording from "../live/StartRecording.vue";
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

const { data: collector } = useQuery({
  queryKey: ["collector"],
  queryFn: () => parseResponse(client.api.collector.$get()),
  refetchInterval: 2000,
  enabled: () => !signedOut.value,
});
const queryClient = useQueryClient();
watch(
  [() => collector.value?.current?.log, () => collector.value?.toFetch],
  ([, toFetch = 0], [finished, before = 0]) => {
    if (!finished && toFetch >= before) return;
    queryClient.invalidateQueries({ queryKey: ["recordings"] });
    queryClient.invalidateQueries({ queryKey: ["card"] });
  },
);

const percent = new Intl.NumberFormat(undefined, { style: "percent" });

const countOf = (count: number, word: string) =>
  count && `${count} ${word}${count === 1 ? "" : "s"}`;

const collecting = computed(() => {
  const task = collector.value?.current;
  if (task) {
    return task.step === "downloading"
      ? `Downloading ${logTitle(task.log)}, ${percent.format(task.progress)}`
      : `Importing ${logTitle(task.log)}`;
  }
  const { toSend = 0, changesToSend = 0, toFetch = 0 } = collector.value ?? {};
  const waiting = [countOf(toSend, "run"), countOf(changesToSend, "change")].filter(Boolean);
  if (waiting.length) return `${waiting.join(" and ")} to send online`;
  return toFetch ? `${countOf(toFetch, "run")} to get from online` : undefined;
});

const file = computed(() => car.value?.status?.file ?? null);

/** What the state alone does not say. */
const situation = computed(() => {
  const { silentSeconds = null, recordingSeconds = null, place } = car.value ?? {};
  const name = file.value && logTitle(file.value);
  switch (state.value) {
    case "starting":
      return "Waiting for GPS time, up to 3 s";
    case "recording":
      if (place?.stopped && !place.lost) return whereabouts(place).words;
      return recordingSeconds === null ? name : `${name}, ${formatClock(recordingSeconds, false)}`;
    case "reconnecting":
      return silentSeconds === null
        ? undefined
        : `No data for ${formatClock(silentSeconds, false)}`;
    case "offline":
      return silentSeconds === null
        ? undefined
        : `Last seen at ${timeFormat.format(Date.now() - silentSeconds * 1000)}`;
    case "idle":
      return name ? `Last recording: ${name}` : undefined;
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
/** The moment just marked, while something can be said about it. */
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
/** What can be done with the last recording. */
const onLast = computed(() => ({
  ...(lastRun.value && { open: () => router.push(lastRun.value ?? "") }),
  ...(file.value && { rename: () => (renaming.value = file.value) }),
}));
/** What the crew must know at once, unless the line under the state answers a command. */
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
  <!-- Something wrong with this computer: its backups or its disk. -->
  <p v-if="collector?.alert" class="px-4.5 py-1.5 text-sm">
    <UiStatus tone="warn">{{ collector.alert }}</UiStatus>
  </p>
  <CarBarSmall class="pt-2 lg:hidden" v-bind="shared" to="/live" @mark="markMoment" />
  <CarBarFull
    class="max-lg:hidden"
    v-bind="shared"
    :warnings="car?.problems.length"
    @start="starting = true"
    @stop="stop.mutate()"
    @mark="markMoment"
    @warnings="router.push('/car')"
    v-on="onLast"
  />
  <UiDialog v-model:open="starting" title="New recording">
    <StartRecording take-focus @started="starting = false" />
  </UiDialog>
  <RenameLog v-model:file="renaming" />
  <UiDialog v-if="marked" open :title="marked.title" @update:open="marked = null">
    <NoteForm :target="{ mark: marked.id }" @done="marked = null" />
  </UiDialog>
</template>
