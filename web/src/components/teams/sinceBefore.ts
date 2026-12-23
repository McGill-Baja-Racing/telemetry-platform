import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { computed, type Ref } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { formatChange, formatValue, shortDay } from "../../format.ts";

/** A figure at the top of a team's page. */
export type TeamFigure = {
  label: string;
  value: number | null | undefined;
  digits: number;
  unit?: string;
  hint?: string;
  to?: RouteLocationRaw;
  /**
   * Set when two days' figures can be compared. `from` names what read it, as two sensors can
   * disagree, and `place` where it happened, for a figure that depends on the ground.
   */
  like?: { from?: string | null; place?: Place };
};

/** In degrees, null without a fix. */
type Place = { lat: number | null; lon: number | null };

/** How far apart two readings at the same place can be, in degrees: about 2 km. */
const SAME_PLACE = 0.02;

const near = (a: number | null, b: number | null) =>
  a !== null && b !== null && Math.abs(a - b) < SAME_PLACE;

function alike(figure: TeamFigure, before: TeamFigure) {
  const [mine, theirs] = [figure.like, before.like];
  if (!mine || !theirs || mine.from !== theirs.from || before.value == null) return false;
  const [here, there] = [mine.place, theirs.place];
  if (!here || !there) return here === there;
  return near(here.lat, there.lat) && near(here.lon, there.lon);
}

/** A figure's value on an earlier day. */
export type Past = { value: number; day: string };

/**
 * For each figure that can be compared, by label, its value on the last of `days` with a figure
 * like it. `days` come newest first and are read one at a time, until every figure has one.
 */
export async function lastAlike<Day extends { day: string }>(
  figures: TeamFigure[],
  days: Day[],
  read: (day: Day) => Promise<TeamFigure[]>,
) {
  const found: Record<string, Past> = {};
  const wanted = figures.filter((figure) => figure.like && figure.value != null);
  for (const day of days) {
    if (wanted.every(({ label }) => found[label])) break;
    const theirs = await read(day);
    for (const figure of wanted) {
      const before = theirs.find(({ label }) => label === figure.label);
      if (before && alike(figure, before))
        found[figure.label] ??= { value: before.value as number, day: day.day };
    }
  }
  return found;
}

/**
 * Such as "−0.2 vs Nov 1", from the values as shown so that it agrees with them, or "" without an
 * earlier value.
 */
export function sinceText({ value, digits }: TeamFigure, past: Past | undefined) {
  if (value == null || !past) return "";
  // Rounded as `formatValue` rounds, which `toFixed` does not: 2.55 shows as 2.6.
  const options = { maximumFractionDigits: digits, useGrouping: false };
  const shown = (number: number) => Number(number.toLocaleString("en-US", options));
  return `${formatChange(shown(value) - shown(past.value), digits)} vs ${shortDay(past.day)}`;
}

type Sources<Data> = {
  key: string;
  read: (query: { runs: string }) => Promise<Data>;
  figuresOf: (data: Data) => TeamFigure[];
  /** What `read` gave for the day shown. */
  data: Ref<unknown>;
  /** The days before it that can hold a figure like its own, newest first. */
  earlier: Ref<{ day: string; ids: string }[]>;
};

/**
 * The day's figures as the page shows them, each compared one with how it changed. The earlier days
 * are read once the day itself is there, so that the page does not wait for them.
 */
export function useFigures<Data>({ key, read, figuresOf, data, earlier }: Sources<Data>) {
  const figures = computed(() => (data.value === undefined ? [] : figuresOf(data.value as Data)));
  const compared = computed(() =>
    figures.value.map(({ label, value, like }) => [label, value != null, like]),
  );
  const queryClient = useQueryClient();
  /** Cached under the key the day has when it is shown, so that picking it then takes no time. */
  const readDay = async ({ ids }: { ids: string }) =>
    figuresOf(
      await queryClient.fetchQuery({
        queryKey: ["team-day", key, ids],
        queryFn: () => read({ runs: ids }),
        staleTime: Number.POSITIVE_INFINITY,
      }),
    );
  const { data: past } = useQuery({
    queryKey: ["team-before", key, earlier, compared],
    queryFn: () => lastAlike(figures.value, earlier.value, readDay),
    enabled: computed(() => figures.value.some(({ like }) => like) && earlier.value.length > 0),
    staleTime: 0,
  });
  return computed(() =>
    figures.value.map((figure) => {
      const { label, value, digits, unit, hint, to, like } = figure;
      const compares = like && value != null && earlier.value.length > 0;
      const change = compares ? sinceText(figure, past.value?.[label]) : undefined;
      return { label, value: formatValue(value, digits), unit, hint, to, change };
    }),
  );
}
