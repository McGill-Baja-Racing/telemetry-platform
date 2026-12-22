import { useQuery } from "@tanstack/vue-query";
import { type InferResponseType, parseResponse } from "hono/client";
import { computed, reactive } from "vue";
import { client } from "../../api.ts";
import { useQueryParam } from "../../composables/useQueryParam.ts";
import { localDay } from "../../format.ts";
import { runLink } from "../run/queries.ts";
import type { Column } from "../ui/types.ts";

const api = client.api.teams;

export type TeamRun = InferResponseType<typeof api.runs.$get>[number];
type Sensor = "suspension" | "powertrain" | "brakes";

/**
 * A test day, kept in the address, with what `read` gives for its runs. Without one in the address,
 * the last day that has something from the `sensor`.
 */
export function useTeamDay<Data>(
  key: string,
  read: (query: { runs: string }) => Promise<Data>,
  sensor?: Sensor,
) {
  const { data: runs, error: runsError } = useQuery({
    queryKey: ["team-runs"],
    queryFn: () => parseResponse(api.runs.$get()),
    staleTime: 0,
  });
  const has = (run: TeamRun) => !sensor || run[sensor];
  /** Newest first. */
  const days = computed(() =>
    [...Map.groupBy(runs.value ?? [], (run) => localDay(run.startedAt))].reverse(),
  );
  const picked = useQueryParam("day");
  const shown = computed(
    () =>
      days.value.find(([day]) => day === picked.value) ??
      days.value.find(([, list]) => list.some(has)) ??
      days.value[0],
  );
  const ids = computed(() => (shown.value?.[1] ?? []).map((run) => run.id).join(","));
  const { data, error } = useQuery({
    queryKey: ["team-day", key, ids],
    queryFn: () => read({ runs: ids.value }),
    enabled: computed(() => ids.value !== ""),
    staleTime: 0,
  });

  return reactive({
    /** The days on which the car drove. */
    days: computed(() => days.value.map(([day]) => day)),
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

/** A column of numbers unless `align` says otherwise, whose cells can lead to a moment. */
export type TeamColumn<Row> = Column & {
  text?: (row: Row) => string;
  moment?: (row: Row) => Moment;
};
