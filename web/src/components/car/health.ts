import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { type InferResponseType, parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { client, useShared } from "../../api.ts";
import { formatClock, formatValue } from "../../format.ts";
import { nodeLabel } from "../../signals.ts";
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

export function useCarRuns() {
  return useShared("diagnostics", () => parseResponse(api.$get()));
}

function askedFor(id: MaybeRefOrGetter<number | string | undefined>) {
  return {
    param: computed(() => ({ id: String(toValue(id) ?? "") })),
    enabled: computed(() => toValue(id) !== undefined),
  };
}

/** Runs in a row are counted up to 10. */
export function useStreaks(id: MaybeRefOrGetter<number | undefined>) {
  const { param, enabled } = askedFor(id);
  return useQuery({
    queryKey: ["diagnostics", param, "streaks"],
    queryFn: () => parseResponse(api[":id"].streaks.$get({ param: param.value })),
    enabled,
  });
}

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
