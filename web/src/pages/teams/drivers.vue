<script setup lang="ts">
import { useQueries } from "@tanstack/vue-query";
import { parseResponse } from "hono/client";
import { computed, ref } from "vue";
import { client, errorText, useFailure, useSend } from "../../api.ts";
import { markSkipped, readLaps, useSharedLaps } from "../../components/run/laps.ts";
import { momentLink, useRun } from "../../components/run/queries.ts";
import { bestLap } from "../../components/run/run.ts";
import TeamPage from "../../components/teams/TeamPage.vue";
import TeamTable from "../../components/teams/TeamTable.vue";
import { type TeamColumn, useTeamDay } from "../../components/teams/teamDay.ts";
import UiFigures from "../../components/ui/UiFigures.vue";
import UiTextField from "../../components/ui/UiTextField.vue";
import { formatClock, formatLap, formatValue, timeFormat } from "../../format.ts";

const api = client.api.teams.drivers;
const day = useTeamDay("drivers", (query) => parseResponse(api.$get({ query })));

const longest = computed(() => {
  const [run] = (day.data?.runs ?? []).toSorted((a, b) => b.moving - a.moving);
  return run && String(run.run);
});
const { track, placed, linesFailure } = useRun(longest);
const { shared } = useSharedLaps();
const found = useQueries({
  queries: computed(() =>
    (track.data.value && shared.value ? (day.data?.runs ?? []) : []).map(({ run }) => {
      const param = { id: String(run) };
      return {
        queryKey: ["laps", param, placed.value],
        queryFn: () => readLaps(param, placed.value),
      };
    }),
  ),
});
const lapsFailure = useFailure(
  track.error,
  computed(() => found.value.find(({ error }) => error)?.error ?? null),
);
const rows = computed(() =>
  (day.data?.runs ?? []).map(({ run, driver, moving, topSpeed, from, to }, i) => {
    const laps = found.value[i]?.data?.laps ?? [];
    const skipped = shared.value?.skipped[run] ?? [];
    const counted = markSkipped(laps, skipped).filter((lap) => !lap.skipped);
    const times = counted.map(({ start, end }) => end - start).sort((a, b) => a - b);
    const best = bestLap(counted);
    return {
      run,
      driver,
      moving,
      top: { run, driver, from, to, speed: topSpeed },
      isRead: found.value[i] ? !found.value[i].isPending : track.error.value !== null,
      laps: counted.length,
      best: best && { run, driver, from: best.start, to: best.end, time: best.end - best.start },
      typical: times[Math.floor(times.length / 2)],
    };
  }),
);
type Row = (typeof rows.value)[number];

/** A lap time, a dash when there is none, or dots while the laps are still read. */
function clock(seconds: number | undefined, isRead: boolean) {
  if (seconds !== undefined) return formatLap(seconds);
  return isRead ? "–" : "…";
}
const fastest = computed(() => rows.value.toSorted((a, b) => b.top.speed - a.top.speed)[0]?.top);
// No best until every run is read, or it would jump from one to another as laps arrive.
const allRead = computed(() => rows.value.every((row) => row.isRead));
const best = computed(() => {
  if (!allRead.value) return;
  return rows.value.flatMap((row) => row.best ?? []).sort((a, b) => a.time - b.time)[0];
});
const figures = computed(() => [
  {
    label: "Best lap",
    value: clock(best.value?.time, allRead.value),
    change: best.value?.driver ?? "",
    to: best.value && momentLink(best.value),
  },
  {
    label: "Top speed",
    value: formatValue(fastest.value?.speed, 1),
    unit: "km/h",
    change: fastest.value?.driver ?? "",
    to: fastest.value && momentLink(fastest.value),
  },
  {
    label: "Driving",
    value: formatValue(rows.value.reduce((sum, row) => sum + row.moving, 0) / 60, 0),
    unit: "min",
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
  {
    key: "laps",
    label: "Laps",
    optional: true,
    text: (row) => (row.isRead ? formatValue(row.laps || null, 0) : "…"),
  },
  { key: "best", label: "Best lap", text: (row) => clock(row.best?.time, row.isRead) },
  { key: "typical", label: "Typical lap", optional: true, text: (row) => clock(row.typical, row.isRead) },
  { key: "moving", label: "Driving", optional: true, text: (row) => formatClock(row.moving, false) },
];

const { mutateAsync } = useSend(
  ({ run, driver }: { run: number; driver: string }) =>
    parseResponse(api[":id"].$patch({ param: { id: String(run) }, json: { driver } })),
  ["team-day", "recordings", "recording"],
);
const failed = ref<string | null>(null);
/** Each save catches its own failure, so that one still under way is not lost to the next. */
async function save(run: number, driver: string) {
  failed.value = null;
  const startedAt = day.runs.find(({ id }) => id === run)?.startedAt ?? "";
  try {
    await mutateAsync({ run, driver });
  } catch (error) {
    const time = timeFormat.format(Date.parse(startedAt));
    failed.value = `Driver of the ${time} run not saved: ${errorText(error as Error)}`;
  }
}

/** Selects the name in the field at `place`, so that typing replaces it. */
function edit(place: Element) {
  const input = place.querySelector("input");
  input?.focus();
  input?.select();
}

/** Enter goes down the column, as in a spreadsheet, and leaving a field saves it. */
function editNext(event: KeyboardEvent) {
  const input = event.target as HTMLInputElement;
  const next = input.closest("tr")?.nextElementSibling;
  if (next) edit(next);
  else input.blur();
}
</script>

<template>
  <TeamPage team="Drivers" :day>
    <template v-if="day.data">
      <UiFigures :items="figures" />
      <p v-if="failed ?? linesFailure ?? lapsFailure" role="alert" class="text-crit">
        {{ failed ?? linesFailure ?? lapsFailure }}
      </p>
      <TeamTable title="Runs" crowded :day :columns :rows>
        <template #driver="{ row }">
          <UiTextField
            :model-value="row.driver ?? ''"
            label="Driver"
            placeholder="Who drove"
            list="drivers"
            class="-my-1.5 w-32 @4xl:w-40"
            @click.stop="edit($event.currentTarget as HTMLElement)"
            @keydown.enter.prevent="editNext"
            @change="save(row.run, ($event.target as HTMLInputElement).value)"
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
            {{ clock(row.best.time, row.isRead) }}
          </RouterLink>
          <template v-else>{{ clock(undefined, row.isRead) }}</template>
        </template>
      </TeamTable>
      <datalist id="drivers">
        <option v-for="name in day.data.names" :key="name" :value="name" />
      </datalist>
    </template>
  </TeamPage>
</template>
