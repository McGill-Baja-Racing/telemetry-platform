/** A run's health as the API gives it, and how the app words it. */
import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { type InferResponseType, parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { client } from "../../api.ts";
import { formatClock, formatValue } from "../../format.ts";
import { nodeLabel } from "../../signals.ts";
import { runLink } from "../run/queries.ts";
import type { Tone } from "../ui/types.ts";

const api = client.api.diagnostics;
type Report = InferResponseType<(typeof api)[":id"]["$get"], 200>;
export type Problem = Report["problems"][number];
export type NodeHealth = Report["nodes"][number];

export const NODE_STATES: Record<NodeHealth["state"], { tone: Tone; word: string }> = {
  ok: { tone: "ok", word: "Fine" },
  warning: { tone: "warn", word: "Warning" },
  failing: { tone: "crit", word: "Failing" },
  dead: { tone: "crit", word: "No sensor data" },
  offline: { tone: "crit", word: "Never responded" },
  unknown: { tone: "off", word: "No health data" },
};

/** The runs with health data, newest first, read again on coming back: others may have arrived. */
export function useCarRuns() {
  return useQuery({
    queryKey: ["diagnostics"],
    queryFn: () => parseResponse(api.$get()),
    staleTime: 0,
  });
}

/** Nothing loads while `id` is undefined. */
function askedFor(id: MaybeRefOrGetter<number | string | undefined>) {
  return {
    param: computed(() => ({ id: String(toValue(id) ?? "") })),
    enabled: computed(() => toValue(id) !== undefined),
  };
}

/** For how many runs in a row, 10 at most, each node has been as it was in a run. */
export function useStreaks(id: MaybeRefOrGetter<number | undefined>) {
  const { param, enabled } = askedFor(id);
  return useQuery({
    queryKey: ["diagnostics", param, "streaks"],
    queryFn: () => parseResponse(api[":id"].streaks.$get({ param: param.value })),
    enabled,
  });
}

/** What failed on the car during a run, by board. Asks for nothing while `id` is undefined. */
export function useRunHealth(id: MaybeRefOrGetter<number | string | undefined>) {
  const { param, enabled } = askedFor(id);
  return useQuery({
    queryKey: ["diagnostics", param],
    queryFn: () => parseResponse(api[":id"].$get({ param: param.value })),
    enabled,
    placeholderData: keepPreviousData,
  });
}

const list = new Intl.ListFormat("en");

export const nodeList = (nodes: string[]) => list.format(nodes.map(nodeLabel));

export function howOften({ count, atLeast, seconds }: Problem) {
  if (count > 1) return `${atLeast ? "over " : ""}${formatValue(count, 0)} times`;
  if (seconds > 1) return `for ${formatClock(seconds, false)}`;
  return count === 1 ? "once" : "";
}

/** The run page at a problem: a few seconds around it, or around its first minute. */
export function momentLink(runId: number | string, from: number, to: number) {
  return runLink(runId, [Math.max(0, from - 5), Math.min(to, from + 55) + 5]);
}
