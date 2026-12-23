import { useQuery } from "@tanstack/vue-query";
import { type InferResponseType, parseResponse } from "hono/client";
import { computed, reactive } from "vue";
import { client } from "../../api.ts";
import { carOf, useCars } from "../../composables/useCars.ts";
import { useQueryParam } from "../../composables/useQueryParam.ts";
import { formatDays, localDay, testDay } from "../../format.ts";
import { runLink } from "../run/queries.ts";
import type { Column } from "../ui/types.ts";
import type { SheetColumn } from "./copyTable.ts";
import { type TeamFigure, useFigures } from "./sinceBefore.ts";

const api = client.api.teams;

export type TeamRun = InferResponseType<typeof api.runs.$get>[number];
type Sensor = "suspension" | "powertrain" | "brakes";

/** Test days looked back through for a figure like the day's, before giving up. */
const FURTHEST = 10;

const idsOf = (runs: TeamRun[]) => runs.map((run) => run.id).join(",");

/** A test day to pick from. */
const dayOption = ([day, runs]: [string, TeamRun[]]) => ({
  label: testDay(`${day}T00:00`),
  value: day,
  aside: runs.length === 1 ? "1 run" : `${runs.length} runs`,
  text: formatDays([day, day]),
});

/** The days before `shown` that have a run `has`, newest first, from days newest first. */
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

/**
 * A test day, kept in the address, with what `read` gives for its runs. Without one in the address,
 * the last day that has something from the `sensor`. `figuresOf` gives the figures at the top of
 * the page, each with how it changed since an earlier day.
 */
export function useTeamDay<Data>(
  key: string,
  read: (query: { runs: string }) => Promise<Data>,
  sensor?: Sensor,
  figuresOf: (data: Data) => TeamFigure[] = () => [],
) {
  const { data: runs, error: runsError } = useQuery({
    queryKey: ["team-runs"],
    queryFn: () => parseResponse(api.runs.$get()),
    staleTime: 0,
  });
  const { cars, isShown } = useCars();
  const has = (run: TeamRun) => !sensor || run[sensor];
  /** Newest first. */
  const days = computed(() =>
    [
      ...Map.groupBy((runs.value ?? []).filter(isShown), (run) => localDay(run.startedAt)),
    ].reverse(),
  );
  const picked = useQueryParam("day");
  const shown = computed(
    () =>
      days.value.find(([day]) => day === picked.value) ??
      days.value.find(([, list]) => list.some(has)) ??
      days.value[0],
  );
  const ids = computed(() => idsOf(shown.value?.[1] ?? []));
  const { data, error } = useQuery({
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
    /** The days on which the car drove, to pick from. */
    days: computed(() => days.value.map(dayOption)),
    day: computed({
      get: () => shown.value?.[0],
      set: (day) => {
        picked.value = day ?? "";
      },
    }),
    runs: computed(() => shown.value?.[1] ?? []),
    without: computed(() => (shown.value?.[1] ?? []).filter((run) => !has(run)).length),
    /** How many days came after this one, when none of them has the sensor. */
    daysSince: computed(() => {
      const later = days.value.slice(0, shown.value ? days.value.indexOf(shown.value) : 0);
      return later.some(([, list]) => list.some(has)) ? 0 : later.length;
    }),
    loaded: computed(() => runs.value !== undefined),
    data,
    figures,
    error: computed(() => runsError.value ?? error.value),
  });
}
export type TeamDay = Omit<ReturnType<typeof useTeamDay>, "data">;

/** A part of a run, in seconds from its start. */
export type Moment = { run: number; from: number; to: number };

/** Seconds shown on each side of a moment, to see what led to it. */
const AROUND = 5;

/** Where a run shows the moment, or the whole run without `from` and `to`. */
export function momentLink({ run, from, to }: { run: number } & Partial<Moment>) {
  const whole = from === undefined || to === undefined;
  return runLink(run, whole ? null : [Math.max(from - AROUND, 0), to + AROUND]);
}

/**
 * A column of numbers unless `align` says otherwise, whose cells can lead to a moment. A cell shows
 * `value` with `digits` decimals, or `text` when it shows more than that, such as a range: `parts`
 * then gives a copy of the table a spreadsheet column for each number.
 */
export type TeamColumn<Row> = Column & {
  value?: (row: Row) => number | string | null | undefined;
  digits?: number;
  text?: (row: Row) => string;
  parts?: SheetColumn<Row>[];
  moment?: (row: Row) => Moment;
};
