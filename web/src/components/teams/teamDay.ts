import { useQuery } from "@tanstack/vue-query";
import { type InferResponseType, parseResponse } from "hono/client";
import { computed, reactive } from "vue";
import { client } from "../../api.ts";
import { carOf, useCars } from "../../composables/useCars.ts";
import { useQueryParam } from "../../composables/useQueryParam.ts";
import { countOf, formatDays, localDay, testDay } from "../../format.ts";
import type { Column } from "../ui/types.ts";
import type { SheetColumn } from "./copyTable.ts";
import { type TeamFigure, useFigures } from "./sinceBefore.ts";

const api = client.api.teams;

export type TeamRun = InferResponseType<typeof api.runs.$get>[number];
type Sensor = "suspension" | "powertrain" | "brakes";

const FURTHEST = 10;

const idsOf = (runs: TeamRun[]) => runs.map((run) => run.id).join(",");

const dayOption =
  (has: (run: TeamRun) => boolean) =>
  ([day, runs]: [string, TeamRun[]]) => ({
    label: testDay(`${day}T00:00`),
    value: day,
    aside: runs.some(has) ? countOf(runs.length, "run") : "No data",
    text: formatDays([day, day]),
  });

function daysBefore(
  days: [string, TeamRun[]][],
  shown: [string, TeamRun[]] | undefined,
  has: (run: TeamRun) => boolean,
) {
  return days
    .slice(shown ? days.indexOf(shown) + 1 : days.length)
    .filter(([, runs]) => runs.some(has))
    .slice(0, FURTHEST)
    .map(([day, runs]) => ({ day, ids: idsOf(runs) }));
}

/** The runs of the cars shown by test day, newest first, and the request that reads them. */
function useTeamDays(isShown: (run: TeamRun) => boolean) {
  const runs = useQuery({
    queryKey: ["team-runs"],
    queryFn: () => parseResponse(api.runs.$get()),
    staleTime: 0,
  });
  const days = computed(() =>
    [
      ...Map.groupBy((runs.data.value ?? []).filter(isShown), (run) => localDay(run.startedAt)),
    ].reverse(),
  );
  return { runs, days };
}

/**
 * A test day, kept in the address, with what `read` gives for its runs; by default the last day
 * with data from the `sensor`. `figuresOf` gives the top figures, compared with an earlier day.
 */
export function useTeamDay<Data>(
  key: string,
  read: (query: { runs: string }) => Promise<Data>,
  sensor?: Sensor,
  figuresOf: (data: Data) => TeamFigure[] = () => [],
) {
  const { cars, isShown } = useCars();
  const has = (run: TeamRun) => !sensor || run[sensor];
  const { runs, days } = useTeamDays(isShown);
  const picked = useQueryParam("day");
  const shown = computed(
    () =>
      days.value.find(([day]) => day === picked.value) ??
      days.value.find(([, list]) => list.some(has)) ??
      days.value[0],
  );
  const ids = computed(() => idsOf(shown.value?.[1] ?? []));
  const { data, error, refetch } = useQuery({
    queryKey: ["team-day", key, ids],
    queryFn: () => read({ runs: ids.value }),
    enabled: computed(() => ids.value !== ""),
    staleTime: 0,
  });

  // Another car has another weight and length: with every car shown, only its own days count.
  const carOfDay = computed(() => shown.value && carOf(cars.value, shown.value[1][0] as TeamRun));
  const hasSame = (run: TeamRun) => has(run) && carOf(cars.value, run) === carOfDay.value;
  const earlier = computed(() => daysBefore(days.value, shown.value, hasSame));
  const figures = useFigures({ key, read, figuresOf, data, earlier });

  return reactive({
    days: computed(() => days.value.map(dayOption(has))),
    day: computed({
      get: () => shown.value?.[0],
      set: (day) => {
        picked.value = day ?? "";
      },
    }),
    runs: computed(() => shown.value?.[1] ?? []),
    without: computed(() => (shown.value?.[1] ?? []).filter((run) => !has(run)).length),
    daysSince: computed(() => {
      const later = days.value.slice(0, shown.value ? days.value.indexOf(shown.value) : 0);
      return later.some(([, list]) => list.some(has)) ? 0 : later.length;
    }),
    loaded: computed(
      () => runs.data.value !== undefined && (ids.value === "" || data.value !== undefined),
    ),
    data,
    figures,
    error: computed(() => runs.error.value ?? error.value),
    /** Reads again what failed. */
    retry: () => {
      if (runs.error.value) runs.refetch();
      else refetch();
    },
  });
}
export type TeamDay = Omit<ReturnType<typeof useTeamDay>, "data">;

/** In seconds from the start of the run. */
export type Moment = { run: number; from: number; to: number };

/**
 * A cell shows `value` with `digits` decimals, or `text`. `parts` are its spreadsheet columns,
 * `moment` what it opens.
 */
export type TeamColumn<Row> = Column & {
  value?: (row: Row) => number | string | null | undefined;
  digits?: number;
  text?: (row: Row) => string;
  parts?: SheetColumn<Row>[];
  moment?: (row: Row) => Moment;
};
