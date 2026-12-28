<script setup lang="ts">
import { ChartLine, Pencil } from "@lucide/vue";
import { computed, ref } from "vue";
import { logStates, useCardLogs } from "../components/live/cardLogs.ts";
import LiveCharts from "../components/live/LiveCharts.vue";
import { logTitle } from "../components/live/logName.ts";
import RenameLog from "../components/live/RenameLog.vue";
import StartRecording from "../components/live/StartRecording.vue";
import { nameStyle } from "../components/run/run.ts";
import { useCar } from "../components/shell/car.ts";
import UiButton from "../components/ui/UiButton.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiSection from "../components/ui/UiSection.vue";
import UiStatus from "../components/ui/UiStatus.vue";

const { car, state } = useCar();
const records = computed(() => ["recording", "stopping", "reconnecting"].includes(state.value));
const file = computed(() => car.value?.status?.file);
const { lastLog, lastRun } = useCardLogs();
const renaming = ref<string | null>(null);
</script>

<template>
  <LiveCharts v-if="records" />
  <UiPage v-else title="Live" fill>
    <p v-if="car === null" class="text-muted">
      The car cannot be reached from here. To see it live, open BajaApp from the laptop on the car's
      Wi-Fi, BajaDAQ.
    </p>
    <p v-else-if="car === undefined" class="text-faint">Looking for the car…</p>
    <p v-else-if="state === 'offline'" class="text-muted">
      The car does not answer. Check that it is on, and that the laptop is on its Wi-Fi, BajaDAQ.
    </p>
    <div v-else class="grid grid-cols-1 items-start gap-10 @3xl:grid-cols-2">
      <UiSection title="New run">
        <StartRecording />
      </UiSection>
      <UiSection v-if="file" title="Last run">
        <p class="flex flex-wrap items-center gap-3">
          <span class="wrap-anywhere" :class="nameStyle(file)">{{ logTitle(file) }}</span>
          <!-- A log that waits or is here says so on the car bar. -->
          <UiStatus v-if="lastLog?.state === 'failed' || lastLog?.state === 'empty'" :tone="logStates[lastLog.state].tone" class="text-sm">
            {{ logStates[lastLog.state].word }}
          </UiStatus>
        </p>
        <div class="flex gap-2.5">
          <UiButton :to="lastRun" :disabled="!lastRun"><ChartLine />Open run</UiButton>
          <UiButton @click="renaming = file"><Pencil />Rename</UiButton>
        </div>
      </UiSection>
    </div>
    <RenameLog v-model:file="renaming" />
  </UiPage>
</template>
