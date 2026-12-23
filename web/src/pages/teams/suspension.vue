<script setup lang="ts">
import { parseResponse } from "hono/client";
import { computed } from "vue";
import { client } from "../../api.ts";
import TeamPage from "../../components/teams/TeamPage.vue";
import TeamTable from "../../components/teams/TeamTable.vue";
import { type TeamColumn, useTeamDay } from "../../components/teams/teamDay.ts";
import UiFigures from "../../components/ui/UiFigures.vue";
import UiIssue from "../../components/ui/UiIssue.vue";
import { formatValue } from "../../format.ts";
import { signalLabel } from "../../signals.ts";

const day = useTeamDay(
  "suspension",
  (query) => parseResponse(client.api.teams.suspension.$get({ query })),
  "suspension",
);
type Suspension = NonNullable<typeof day.data>;
type Shock = Suspension["shocks"][number];

/** On a course a shock never stays still for long: under this share, the sensor is in doubt. */
const DOUBTFUL = 0.25;
const percent = (share: number) => `${formatValue(share * 100, 0)} %`;
const issues = computed(() =>
  (day.data?.shocks ?? [])
    .filter(({ moving }) => moving < DOUBTFUL)
    .map(({ shock, usual, moving }) => ({
      title: `${signalLabel(shock)} hardly moved`,
      effect: `It read ${formatValue(usual, 0)} mm most of the time, and moved in ${percent(moving)} of the time driven`,
    })),
);

const rangeOf = ({ low, high }: Pick<Shock, "low" | "high">) =>
  `${formatValue(low, 0)} to ${formatValue(high, 0)}`;
const figuresOf = ({ shocks }: Suspension) =>
  shocks.map(({ shock, ...read }) => ({
    label: signalLabel(shock),
    value: rangeOf(read),
    unit: "mm",
  }));

type Run = Suspension["runs"][number];
const byRun = computed(() =>
  (day.data?.shocks ?? []).map(({ shock }, i): TeamColumn<Run> => {
    const label = signalLabel(shock);
    const part = (what: "usual" | "low" | "high", name: string) => ({
      label: `${label} ${name} (mm)`,
      digits: 0,
      value: (row: Run) => row.shocks[i]?.[what],
    });
    return {
      key: shock,
      label: `${label} (mm)`,
      text: ({ shocks: { [i]: read } }) =>
        read ? `${formatValue(read.usual, 0)} (${rangeOf(read)})` : "–",
      parts: [part("usual", "usual"), part("low", "lowest"), part("high", "highest")],
    };
  }),
);
type Move = Suspension["moves"][number];
const moves: TeamColumn<Move>[] = [
  { key: "shock", label: "Shock", align: "left", value: (row) => signalLabel(row.shock) },
  {
    key: "range",
    label: "Between (mm)",
    text: rangeOf,
    parts: [
      { label: "Lowest (mm)", digits: 0, value: (row) => row.low },
      { label: "Highest (mm)", digits: 0, value: (row) => row.high },
    ],
  },
];
const hits = (["x", "y", "z"] as const).map(
  (axis): TeamColumn<Suspension["hits"][number]> => ({
    key: axis,
    label: `${axis.toUpperCase()} (g)`,
    digits: 2,
    value: (row) => row[axis],
  }),
);

const SHOCKS = ["front_lin_pot_1", "front_lin_pot_2", "rear_lin_pot_1", "rear_lin_pot_2"];
const lines = computed(() => {
  if (!day.data) return [];
  const read: string[] = day.data.shocks.map(({ shock }) => shock);
  const missing = SHOCKS.filter((shock) => !read.includes(shock)).map(signalLabel);
  if (!day.data.hits.length) missing.push("Acceleration");
  return missing.length ? [`Nothing from ${missing.join(", ")}`] : [];
});
</script>

<template>
  <TeamPage team="Suspension" sensor="shock position or acceleration" :day :lines>
    <template v-if="day.data">
      <div v-if="issues.length" class="grid grid-cols-1 divide-y divide-line border-y border-line">
        <UiIssue
          v-for="issue in issues"
          :key="issue.title"
          v-bind="issue"
          check="Check the sensor and its wiring before using its readings"
        />
      </div>
      <UiFigures v-if="day.data.shocks.length" :items="figuresOf(day.data)" />
      <TeamTable title="Usual shock position and range by run" :day :columns="byRun" :rows="day.data.runs" />
      <TeamTable title="Largest moves within 2 s" :day :columns="moves" :rows="day.data.moves" />
      <TeamTable title="Hardest hits" :day :columns="hits" :rows="day.data.hits" />
    </template>
  </TeamPage>
</template>
