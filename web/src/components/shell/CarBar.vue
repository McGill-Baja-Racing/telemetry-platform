<script setup lang="ts">
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { client, signedOut, useFailure } from "../../api.ts";
import { formatClock, timeFormat } from "../../format.ts";
import { car as shownCar } from "../../navigation.ts";
import { logTitle } from "../live/logName.ts";
import RenameLog from "../live/RenameLog.vue";
import StartRecording from "../live/StartRecording.vue";
import UiDialog from "../ui/UiDialog.vue";
import UiStatus from "../ui/UiStatus.vue";
import CarBarFull from "./CarBarFull.vue";
import CarBarSmall from "./CarBarSmall.vue";
import { useCar, useStop } from "./car.ts";

/** The car at the bottom of every page: its state, the logs coming off it, and its commands. */
const { car, state } = useCar();
const router = useRouter();

const { data: collector } = useQuery({
  queryKey: ["collector"],
  queryFn: () => parseResponse(client.api.collector.$get()),
  refetchInterval: 2000,
  enabled: () => !signedOut.value,
});
const queryClient = useQueryClient();
watch(
  () => collector.value?.current?.log,
  (_, finished) => {
    if (!finished) return;
    queryClient.invalidateQueries({ queryKey: ["recordings"] });
    queryClient.invalidateQueries({ queryKey: ["card"] });
  },
);

const percent = new Intl.NumberFormat(undefined, { style: "percent" });

const collecting = computed(() => {
  const task = collector.value?.current;
  if (task) {
    return task.step === "downloading"
      ? `Downloading ${logTitle(task.log)}, ${percent.format(task.progress)}`
      : `Importing ${logTitle(task.log)}`;
  }
  const count = collector.value?.toSend;
  return count ? `${count} ${count === 1 ? "run" : "runs"} to send online` : undefined;
});

const file = computed(() => car.value?.status?.file ?? null);

/** What the state alone does not say. */
const situation = computed(() => {
  const { silentSeconds = null, recordingSeconds = null } = car.value ?? {};
  const name = file.value && logTitle(file.value);
  switch (state.value) {
    case "starting":
      return "Waiting for GPS time, up to 3 s";
    case "recording":
      return recordingSeconds === null ? name : `${name}, ${formatClock(recordingSeconds, false)}`;
    case "reconnecting":
      return silentSeconds === null ? undefined : `No data for ${silentSeconds} s`;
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
const failure = useFailure(stop.error);

const detail = computed(() => failure.value ?? collecting.value ?? situation.value ?? undefined);
const starting = ref(false);
const renaming = ref<string | null>(null);
const shared = computed(() => ({ number: shownCar.number, state: state.value, detail: detail.value }));
</script>

<template>
  <!-- Something wrong with this computer: its backups or its disk. -->
  <p v-if="collector?.alert" class="px-4.5 py-1.5 text-sm">
    <UiStatus tone="warn">{{ collector.alert }}</UiStatus>
  </p>
  <CarBarSmall class="pt-2 lg:hidden" v-bind="shared" to="/live" />
  <CarBarFull
    class="max-lg:hidden"
    v-bind="shared"
    :warnings="car?.problems.length"
    @start="starting = true"
    @stop="stop.mutate()"
    @warnings="router.push('/car')"
    v-on="file ? { rename: () => (renaming = file) } : {}"
  />
  <UiDialog v-model:open="starting" title="New recording">
    <StartRecording take-focus @started="starting = false" />
  </UiDialog>
  <RenameLog v-model:file="renaming" />
</template>
