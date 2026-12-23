<script setup lang="ts">
import { ChartLine, Pencil } from "@lucide/vue";
import { computed, ref } from "vue";
import { useCardLogs } from "../components/live/cardLogs.ts";
import LiveCharts from "../components/live/LiveCharts.vue";
import { logTitle } from "../components/live/logName.ts";
import RenameLog from "../components/live/RenameLog.vue";
import StartRecording from "../components/live/StartRecording.vue";
import { useCar } from "../components/shell/car.ts";
import UiButton from "../components/ui/UiButton.vue";
import UiPage from "../components/ui/UiPage.vue";
import UiSection from "../components/ui/UiSection.vue";

const { car, state } = useCar();
const records = computed(() => ["recording", "stopping", "reconnecting"].includes(state.value));
const file = computed(() => car.value?.status?.file);
const { lastRun } = useCardLogs();
const renaming = ref<string | null>(null);
</script>

<template>
  <UiPage title="Live" fill>
    <LiveCharts v-if="records" />
    <p v-else-if="car === null" class="text-muted">
      This server has no car. Open the app from the laptop on the car's Wi-Fi to see it live.
    </p>
    <p v-else-if="car === undefined" class="text-faint">Looking for the car…</p>
    <p v-else-if="state === 'offline'" class="text-muted">
      The car does not answer. Check that it is on, and that the laptop is on its Wi-Fi, BajaDAQ.
    </p>
    <div v-else class="grid grid-cols-1 items-start gap-10 @3xl:grid-cols-2">
      <UiSection title="New recording">
        <StartRecording />
      </UiSection>
      <UiSection v-if="file" title="Last recording">
        <p class="font-mono text-sm wrap-anywhere">{{ logTitle(file) }}</p>
        <div class="flex gap-2.5">
          <UiButton variant="primary" :to="lastRun" :disabled="!lastRun"><ChartLine />Open run</UiButton>
          <UiButton @click="renaming = file"><Pencil />Rename</UiButton>
        </div>
      </UiSection>
    </div>
    <RenameLog v-model:file="renaming" />
  </UiPage>
</template>
