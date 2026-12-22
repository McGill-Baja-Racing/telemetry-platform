<script setup lang="ts">
import { parseResponse } from "hono/client";
import { client } from "../../api.ts";
import TeamPage from "../../components/teams/TeamPage.vue";
import TeamTable from "../../components/teams/TeamTable.vue";
import { momentLink, type TeamColumn, useTeamDay } from "../../components/teams/teamDay.ts";
import UiFigures from "../../components/ui/UiFigures.vue";
import { formatValue } from "../../format.ts";

const day = useTeamDay(
  "brakes",
  (query) => parseResponse(client.api.teams.brakes.$get({ query })),
  "brakes",
);
type Brakes = NonNullable<typeof day.data>;
type Braking = Brakes["hardest"][number];
type Run = Brakes["runs"][number];

const figuresOf = ({ count, ratio, highestFront, highestRear }: Brakes) => [
  { label: "Braking events", value: formatValue(count, 0) },
  {
    label: "Highest front",
    value: formatValue(highestFront?.front, 0),
    unit: "psi",
    to: highestFront && momentLink(highestFront),
  },
  {
    label: "Highest rear",
    value: formatValue(highestRear?.rear, 0),
    unit: "psi",
    to: highestRear && momentLink(highestRear),
  },
  { label: "Rear to front", value: formatValue(ratio, 2) },
];

const byRun: TeamColumn<Run>[] = [
  { key: "count", label: "Events", optional: true, text: (row) => formatValue(row.count, 0) },
  {
    key: "front",
    label: "Hardest, front (psi)",
    optional: true,
    text: (row) => formatValue(row.hardest.front, 0),
    moment: (row) => row.hardest,
  },
  {
    key: "rear",
    label: "Rear (psi)",
    optional: true,
    text: (row) => formatValue(row.hardest.rear, 0),
    moment: (row) => row.hardest,
  },
  { key: "ratio", label: "Rear to front", text: (row) => formatValue(row.ratio, 2) },
  {
    key: "drift",
    label: "From start to end",
    text: ({ ratioAtStart, ratioAtEnd }) =>
      ratioAtStart === null
        ? "–"
        : `${formatValue(ratioAtStart, 2)} → ${formatValue(ratioAtEnd, 2)}`,
  },
];
const hardest: TeamColumn<Braking>[] = [
  {
    key: "speed",
    label: "Speed (km/h)",
    text: (row) => `${formatValue(row.speedBefore, 0)} → ${formatValue(row.speedAfter, 0)}`,
  },
  { key: "front", label: "Front (psi)", text: (row) => formatValue(row.front, 0) },
  { key: "rear", label: "Rear (psi)", text: (row) => formatValue(row.rear, 0) },
  { key: "ratio", label: "Rear to front", optional: true, text: (row) => formatValue(row.ratio, 2) },
];
</script>

<template>
  <TeamPage team="Brakes" sensor="brake pressure" :day>
    <template v-if="day.data">
      <UiFigures :items="figuresOf(day.data)" />
      <TeamTable title="Rear to front by run" :day :columns="byRun" :rows="day.data.runs" />
      <TeamTable title="Hardest braking" :day :columns="hardest" :rows="day.data.hardest" />
    </template>
  </TeamPage>
</template>
