<script setup lang="ts">
import { type InferResponseType, parseResponse } from "hono/client";
import { client } from "../../api.ts";
import type { TeamFigure } from "../../components/teams/sinceBefore.ts";
import TeamPage from "../../components/teams/TeamPage.vue";
import TeamTable from "../../components/teams/TeamTable.vue";
import { momentLink, type TeamColumn, useTeamDay } from "../../components/teams/teamDay.ts";
import UiFigures from "../../components/ui/UiFigures.vue";
import { formatValue } from "../../format.ts";

const api = client.api.teams.brakes;
type Brakes = InferResponseType<typeof api.$get, 200>;
type Braking = Brakes["hardest"][number];
type Run = Brakes["runs"][number];

const figuresOf = ({ count, ratio, comparable, highestFront, highestRear }: Brakes) =>
  [
    { label: "Braking events", value: count, digits: 0 },
    {
      label: "Highest front",
      value: highestFront?.front,
      digits: 0,
      unit: "psi",
      to: highestFront && momentLink(highestFront),
    },
    {
      label: "Highest rear",
      value: highestRear?.rear,
      digits: 0,
      unit: "psi",
      to: highestRear && momentLink(highestRear),
    },
    // The balance is the car's own setting. Counts and peaks follow the track and the driving.
    { label: "Rear to front", value: ratio, digits: 2, like: comparable ? {} : undefined },
  ] satisfies TeamFigure[];

const day = useTeamDay("brakes", (query) => parseResponse(api.$get({ query })), "brakes", figuresOf);

const byRun: TeamColumn<Run>[] = [
  { key: "count", label: "Events", optional: true, value: (row) => row.count },
  {
    key: "front",
    label: "Hardest, front (psi)",
    optional: true,
    value: (row) => row.hardest.front,
    moment: (row) => row.hardest,
  },
  {
    key: "rear",
    label: "Rear (psi)",
    optional: true,
    value: (row) => row.hardest.rear,
    moment: (row) => row.hardest,
  },
  { key: "ratio", label: "Rear to front", digits: 2, value: (row) => row.ratio },
  {
    key: "drift",
    label: "From start to end",
    text: ({ ratioAtStart, ratioAtEnd }) =>
      ratioAtStart === null
        ? "–"
        : `${formatValue(ratioAtStart, 2)} → ${formatValue(ratioAtEnd, 2)}`,
    parts: [
      { label: "Rear to front at start", digits: 2, value: (row) => row.ratioAtStart },
      { label: "Rear to front at end", digits: 2, value: (row) => row.ratioAtEnd },
    ],
  },
];
const hardest: TeamColumn<Braking>[] = [
  {
    key: "speed",
    label: "Speed (km/h)",
    text: (row) => `${formatValue(row.speedBefore, 0)} → ${formatValue(row.speedAfter, 0)}`,
    parts: [
      { label: "Speed before (km/h)", digits: 0, value: (row) => row.speedBefore },
      { label: "Speed after (km/h)", digits: 0, value: (row) => row.speedAfter },
    ],
  },
  { key: "front", label: "Front (psi)", value: (row) => row.front },
  { key: "rear", label: "Rear (psi)", value: (row) => row.rear },
  { key: "ratio", label: "Rear to front", optional: true, digits: 2, value: (row) => row.ratio },
];
</script>

<template>
  <TeamPage team="Brakes" sensor="brake pressure" :day>
    <template v-if="day.data">
      <UiFigures :items="day.figures" />
      <TeamTable title="Rear to front by run" :day :columns="byRun" :rows="day.data.runs" />
      <TeamTable title="Hardest braking" :day :columns="hardest" :rows="day.data.hardest" />
    </template>
  </TeamPage>
</template>
