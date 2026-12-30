<script setup lang="ts">
import { computed } from "vue";
import CardLogs from "../components/live/CardLogs.vue";
import CarNow from "../components/live/CarNow.vue";
import LiveCharts from "../components/live/LiveCharts.vue";
import StartRecording from "../components/live/StartRecording.vue";
import { useCar } from "../components/shell/car.ts";
import UiPage from "../components/ui/UiPage.vue";
import UiSection from "../components/ui/UiSection.vue";

const { car, state } = useCar();
const records = computed(() => ["recording", "stopping", "reconnecting"].includes(state.value));
</script>

<template>
  <LiveCharts v-if="records" />
  <UiPage v-else title="Live">
    <p v-if="car === null" class="text-muted">
      The car cannot be reached from here. To see it live, open BajaApp from the laptop on the car's
      Wi-Fi, BajaDAQ.
    </p>
    <p v-else-if="car === undefined" class="text-faint">Looking for the car…</p>
    <p v-else-if="state === 'offline'" class="text-muted">
      The car does not answer. Check that it is on, and that the laptop is on its Wi-Fi, BajaDAQ.
    </p>
    <template v-else>
      <div class="grid grid-cols-1 items-start gap-10 @3xl:grid-cols-2">
        <UiSection title="New run"><StartRecording /></UiSection>
        <UiSection title="Last runs" class="@container"><CardLogs short /></UiSection>
      </div>
      <CarNow />
    </template>
  </UiPage>
</template>
