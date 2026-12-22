<script setup lang="ts">
import { useQueries } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { computed } from "vue";
import { client, useFailure, useSend } from "../../api.ts";
import { markSkipped, readLaps, useRun, useSkips } from "../../components/run/queries.ts";
import { bestLap } from "../../components/run/run.ts";
import TrackMap from "../../components/run/TrackMap.vue";
import TeamPage from "../../components/teams/TeamPage.vue";
import TeamTable from "../../components/teams/TeamTable.vue";
import { momentLink, type TeamColumn, useTeamDay } from "../../components/teams/teamDay.ts";
import UiFigures from "../../components/ui/UiFigures.vue";
import UiSection from "../../components/ui/UiSection.vue";
import UiTextField from "../../components/ui/UiTextField.vue";
import { formatClock, formatValue } from "../../format.ts";

const api = client.api.teams.drivers;
const day = useTeamDay("drivers", (query) => parseResponse(api.$get({ query })));

/** The run with the most of the track, whose start line cuts every run of the day into laps. */
const longest = computed(() => {
  const [run] = (day.data?.runs ?? []).toSorted((a, b) => b.moving - a.moving);
  return run && String(run.run);
});
const { track, hasTrack, lines, place, gates } = useRun(longest);
/** Until the start line is placed, no run has laps. */
const toPlace = computed(() => hasTrack.value && lines.value.length === 0);
const found = useQueries({
  queries: computed(() =>
    (lines.value.length ? (day.data?.runs ?? []) : []).map(({ run }) => {
      const param = { id: String(run) };
      return {
        queryKey: ["laps", param, lines.value],
        queryFn: () => readLaps(param, lines.value),
      };
    }),
  ),
});
const skips = useSkips();

const rows = computed(() =>
  (day.data?.runs ?? []).map(({ run, driver, moving, topSpeed, from, to }, i) => {
    const laps = found.value[i]?.data?.laps ?? [];
    const counted = markSkipped(laps, skips.value[run] ?? []).filter((lap) => !lap.skipped);
    const times = counted.map(({ start, end }) => end - start).sort((a, b) => a - b);
    const best = bestLap(counted);
    return {
      run,
      driver,
      moving,
      top: { run, from, to, speed: topSpeed },
      laps: counted.length,
      best: best && { run, from: best.start, to: best.end, time: best.end - best.start },
      typical: times[Math.floor(times.length / 2)],
    };
  }),
);
type Row = (typeof rows.value)[number];

const clock = (seconds?: number) => (seconds === undefined ? "–" : formatClock(seconds));
const fastest = computed(() => rows.value.toSorted((a, b) => b.top.speed - a.top.speed)[0]?.top);
const best = computed(
  () => rows.value.flatMap((row) => row.best ?? []).sort((a, b) => a.time - b.time)[0],
);
const figures = computed(() => [
  {
    label: "Best lap",
    value: clock(best.value?.time),
    hint: toPlace.value ? "Set the start line below" : undefined,
    to: best.value && momentLink(best.value),
  },
  {
    label: "Top speed",
    value: formatValue(fastest.value?.speed, 1),
    unit: "km/h",
    to: fastest.value && momentLink(fastest.value),
  },
  {
    label: "Driving",
    value: formatClock(rows.value.reduce((sum, row) => sum + row.moving, 0), false),
  },
]);

const columns: TeamColumn<Row>[] = [
  { key: "driver", label: "Driver", align: "left" },
  {
    key: "top",
    label: "Top speed (km/h)",
    optional: true,
    text: (row) => formatValue(row.top.speed, 1),
    moment: (row) => row.top,
  },
  { key: "laps", label: "Laps", optional: true, text: (row) => formatValue(row.laps || null, 0) },
  { key: "best", label: "Best lap" },
  { key: "typical", label: "Typical lap", optional: true, text: (row) => clock(row.typical) },
  { key: "moving", label: "Driving", optional: true, text: (row) => formatClock(row.moving, false) },
];

const { mutate: save, error } = useSend(
  ({ run, driver }: { run: number; driver: string }) =>
    parseResponse(api[":id"].$patch({ param: { id: String(run) }, json: { driver } })),
  ["team-day"],
);
const failure = useFailure(error);
</script>

<template>
  <TeamPage team="Drivers" :day>
    <template v-if="day.data">
      <UiFigures :items="figures" />
      <p v-if="failure" role="alert" class="text-crit">{{ failure }}</p>
      <TeamTable title="Runs" :day :columns :rows>
        <template #driver="{ row }">
          <UiTextField
            :model-value="row.driver ?? ''"
            label="Driver"
            placeholder="Who drove"
            list="drivers"
            class="w-32 sm:w-40"
            @click.stop
            @change="save({ run: row.run, driver: ($event.target as HTMLInputElement).value })"
          />
        </template>
        <template #best="{ row }">
          <RouterLink
            v-if="row.best"
            :to="momentLink(row.best)"
            class="hover:underline"
            :class="{ 'font-semibold text-best': row.best.time === best?.time }"
            @click.stop
          >
            {{ clock(row.best.time) }}
          </RouterLink>
          <template v-else>–</template>
        </template>
      </TeamTable>
      <datalist id="drivers">
        <option v-for="name in day.data.names" :key="name" :value="name" />
      </datalist>
      <UiSection v-if="toPlace && track.data.value" title="Laps">
        <div class="grid max-w-sm grid-cols-1 gap-4">
          <TrackMap :track="track.data.value" :gates @place="place" />
          <p class="text-muted">Click the track to set the start line</p>
        </div>
      </UiSection>
    </template>
  </TeamPage>
</template>
