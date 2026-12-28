<script setup lang="ts">
import { parseResponse } from "hono/client";
import { computed } from "vue";
import { client } from "../../api.ts";
import TeamPage from "../../components/teams/TeamPage.vue";
import TeamTable from "../../components/teams/TeamTable.vue";
import { type TeamColumn, useTeamDay } from "../../components/teams/teamDay.ts";
import UiFigures from "../../components/ui/UiFigures.vue";
import UiIssue from "../../components/ui/UiIssue.vue";
import { countOf, formatPercent, formatValue } from "../../format.ts";
import { signalLabel } from "../../signals.ts";

const day = useTeamDay(
  "suspension",
  (query) => parseResponse(client.api.teams.suspension.$get({ query })),
  "suspension",
);
type Suspension = NonNullable<typeof day.data>;
type Shock = Suspension["shocks"][number];

/** A pot that mostly reads 0 has no signal, as in suspensionOf on the server. */
const works = (read?: { usual: number | null } | null) => Boolean(read?.usual);

/** A share of the time driven: a shock that moves less puts its sensor in doubt. */
const DOUBTFUL = 0.25;
const warning = computed(() => {
  const doubtful = (day.data?.shocks ?? []).filter(
    (read) => !works(read) || read.moving < DOUBTFUL,
  );
  if (!doubtful.length) return;
  return {
    title: `Check the wiring of ${countOf(doubtful.length, "shock sensor")}`,
    effect: doubtful
      .map((read) =>
        works(read)
          ? `${signalLabel(read.shock)} moved in only ${formatPercent(read.moving)} of the time driven`
          : `${signalLabel(read.shock)} has no signal`,
      )
      .join(". "),
  };
});

const rangeOf = ({ low, high }: Pick<Shock, "low" | "high">) =>
  `${formatValue(low, 0)} to ${formatValue(high, 0)}`;
const figures = computed(() =>
  (day.data?.shocks ?? []).filter(works).map(({ shock, ...read }) => ({
    label: signalLabel(shock),
    value: rangeOf(read),
    unit: "mm",
  })),
);

type Run = Suspension["runs"][number];
const byRun = computed(() =>
  (day.data?.shocks ?? []).flatMap(({ shock }, i): TeamColumn<Run>[] => {
    const readOf = ({ shocks }: Run) => (works(shocks[i]) ? shocks[i] : undefined);
    if (!day.data?.runs.some(readOf)) return [];
    const label = signalLabel(shock);
    const part = (what: "usual" | "low" | "high", name: string) => ({
      label: `${label} ${name} (mm)`,
      digits: 0,
      value: (row: Run) => readOf(row)?.[what],
    });
    return [
      {
        key: shock,
        label: `${label} (mm)`,
        text: (row) => {
          const read = readOf(row);
          return read ? `${formatValue(read.usual, 0)} (${rangeOf(read)})` : "–";
        },
        parts: [part("usual", "usual"), part("low", "lowest"), part("high", "highest")],
      },
    ];
  }),
);
type Move = Suspension["moves"][number];
const moves: TeamColumn<Move>[] = [
  { key: "shock", label: "Shock", align: "left", value: (row) => signalLabel(row.shock) },
  {
    key: "move",
    label: "Move (mm)",
    text: (row) => `${formatValue(row.high - row.low, 0)} (${rangeOf(row)})`,
    parts: [
      { label: "Move (mm)", digits: 0, value: (row) => row.high - row.low },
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
  if (!day.data.hits.length) missing.push("acceleration");
  const list = new Intl.ListFormat("en", { type: "disjunction" }).format(missing);
  return missing.length ? [`No data from ${list}`] : [];
});
</script>

<template>
  <TeamPage team="Suspension" sensor="shock position or acceleration" :day :lines>
    <template v-if="day.data">
      <UiIssue v-if="warning" v-bind="warning" />
      <UiFigures v-if="figures.length" :items="figures" />
      <TeamTable title="Usual shock position and range by run" :day :columns="byRun" :rows="byRun.length ? day.data.runs : []" />
      <TeamTable title="Largest moves within 2 s" :day :columns="moves" :rows="day.data.moves" />
      <TeamTable title="Hardest hits" :day :columns="hits" :rows="day.data.hits" />
    </template>
  </TeamPage>
</template>
