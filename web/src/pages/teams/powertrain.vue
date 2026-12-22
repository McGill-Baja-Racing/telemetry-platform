<script setup lang="ts">
import { parseResponse } from "hono/client";
import { computed } from "vue";
import { client } from "../../api.ts";
import TeamPage from "../../components/teams/TeamPage.vue";
import TeamTable from "../../components/teams/TeamTable.vue";
import { momentLink, type TeamColumn, useTeamDay } from "../../components/teams/teamDay.ts";
import UiFigures from "../../components/ui/UiFigures.vue";
import { formatValue } from "../../format.ts";

const day = useTeamDay(
  "powertrain",
  (query) => parseResponse(client.api.teams.powertrain.$get({ query })),
  "powertrain",
);
type Powertrain = NonNullable<typeof day.data>;
type Start = Powertrain["starts"][number];
type Run = Powertrain["gearing"]["runs"][number];

const figuresOf = ({ starts: [best], speeds }: Powertrain) => {
  const [fastest] = speeds.toSorted((a, b) => b.topSpeed - a.topSpeed);
  return [
    {
      label: "To 30 km/h",
      hint: "Best standing start",
      value: formatValue(best?.to30, 1),
      unit: "s",
      to: best && momentLink(best),
    },
    {
      label: "Engine speed",
      hint: "In that start",
      value: formatValue(best?.engine, 0),
      unit: "rpm",
      to: best && momentLink(best),
    },
    {
      label: "Top speed",
      value: formatValue(fastest?.topSpeed, 1),
      unit: "km/h",
      to: fastest && momentLink(fastest),
    },
  ];
};

const gearing = computed((): TeamColumn<Run>[] => [
  { key: "engine", label: "Engine (rpm)", text: (row) => formatValue(row.engine, 0) },
  {
    key: "range",
    label: "Most of the time",
    optional: true,
    text: (row) => `${formatValue(row.engineLow, 0)} to ${formatValue(row.engineHigh, 0)}`,
  },
  ...(day.data?.gearing.speeds ?? []).map((speed, i) => ({
    key: `ratio${speed}`,
    label: `At ${speed}`,
    text: (row: Run) => formatValue(row.ratios[i], 2),
  })),
]);
const starts: TeamColumn<Start>[] = [
  { key: "to20", label: "To 20 (s)", text: (row) => formatValue(row.to20, 1) },
  { key: "to30", label: "To 30 (s)", text: (row) => formatValue(row.to30, 1) },
  { key: "engine", label: "Engine (rpm)", text: (row) => formatValue(row.engine, 0) },
];

const lines = computed(() => {
  const from = new Set(day.data?.gearing.runs.map((run) => run.engineFrom));
  if (from.size !== 1) return [];
  return [`Engine speed from the ${from.has("aim") ? "AiM dash" : "engine node"}`];
});
</script>

<template>
  <TeamPage team="Powertrain" sensor="engine speed" :day :lines>
    <template v-if="day.data">
      <UiFigures :items="figuresOf(day.data)" />
      <TeamTable title="Engine to gearbox ratio by speed (km/h)" :day :columns="gearing" :rows="day.data.gearing.runs" />
      <TeamTable title="Best standing starts" :day :columns="starts" :rows="day.data.starts" />
    </template>
  </TeamPage>
</template>
