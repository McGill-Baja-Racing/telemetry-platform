<script setup lang="ts">
import { type InferResponseType, parseResponse } from "hono/client";
import { computed } from "vue";
import { client } from "../../api.ts";
import type { TeamFigure } from "../../components/teams/sinceBefore.ts";
import TeamPage from "../../components/teams/TeamPage.vue";
import TeamTable from "../../components/teams/TeamTable.vue";
import { momentLink, type TeamColumn, useTeamDay } from "../../components/teams/teamDay.ts";
import UiFigures from "../../components/ui/UiFigures.vue";
import { formatValue } from "../../format.ts";

const api = client.api.teams.powertrain;
type Powertrain = InferResponseType<typeof api.$get, 200>;
type Start = Powertrain["starts"][number];
type Run = Powertrain["gearing"]["runs"][number];

const figuresOf = ({ starts: [best], speeds }: Powertrain): TeamFigure[] => {
  const [fastest] = speeds.toSorted((a, b) => b.topSpeed - a.topSpeed);
  return [
    {
      label: "To 30 km/h",
      hint: "Best standing start",
      value: best?.to30,
      digits: 1,
      unit: "s",
      to: best && momentLink(best),
      // A start depends on the ground it was made on.
      like: best && { place: best },
    },
    {
      label: "Engine speed",
      hint: "In that start",
      value: best?.engine,
      digits: 0,
      unit: "rpm",
      to: best && momentLink(best),
      like: best && { from: best.engineFrom },
    },
    // Not compared: the top speed is as high as the longest straight lets it.
    {
      label: "Top speed",
      value: fastest?.topSpeed,
      digits: 1,
      unit: "km/h",
      to: fastest && momentLink(fastest),
    },
  ];
};

const day = useTeamDay("powertrain", (query) => parseResponse(api.$get({ query })), "powertrain", figuresOf);

const gearing = computed((): TeamColumn<Run>[] => [
  { key: "engine", label: "Engine (rpm)", value: (row) => row.engine },
  {
    key: "range",
    label: "Most of the time",
    optional: true,
    text: (row) => `${formatValue(row.engineLow, 0)} to ${formatValue(row.engineHigh, 0)}`,
    parts: [
      { label: "Engine low (rpm)", digits: 0, value: (row) => row.engineLow },
      { label: "Engine high (rpm)", digits: 0, value: (row) => row.engineHigh },
    ],
  },
  ...(day.data?.gearing.speeds ?? []).map((speed, i): TeamColumn<Run> => {
    const value = (row: Run) => row.ratios[i];
    return {
      key: `ratio${speed}`,
      label: `At ${speed}`,
      digits: 2,
      value,
      // Copied away from the table's title, "At 20" would not say of what.
      parts: [{ label: `Ratio at ${speed} km/h`, digits: 2, value }],
    };
  }),
]);
const starts: TeamColumn<Start>[] = [
  { key: "to20", label: "To 20 (s)", digits: 1, value: (row) => row.to20 },
  { key: "to30", label: "To 30 (s)", digits: 1, value: (row) => row.to30 },
  { key: "engine", label: "Engine (rpm)", value: (row) => row.engine },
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
      <UiFigures :items="day.figures" />
      <TeamTable title="Engine to gearbox ratio by speed (km/h)" :day :columns="gearing" :rows="day.data.gearing.runs" />
      <TeamTable title="Best standing starts" :day :columns="starts" :rows="day.data.starts" />
    </template>
  </TeamPage>
</template>
