import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { type InferRequestType, type InferResponseType, parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue, watch } from "vue";
import { client, useDelete, useFailure, useSave, useShared } from "../../api.ts";
import { nameCalculated } from "../../signals.ts";

const api = client.api.formulas;

export type Formula = InferResponseType<typeof api.$get>[number];
export type FormulaDraft = InferRequestType<typeof api.$post>["json"] & { id?: number };

export const formulaFunctions = [
  { call: "abs(x)", help: "x without its sign", insert: "abs()" },
  { call: "sqrt(x)", help: "square root of x", insert: "sqrt()" },
  { call: "min(a, b)", help: "the lower one", insert: "min(, )" },
  { call: "max(a, b)", help: "the higher one", insert: "max(, )" },
  { call: "derivative(x)", help: "change per second", insert: "derivative()" },
  { call: "smooth(x, 0.1)", help: "mean over 0.1 s", insert: "smooth(, 0.1)" },
  { call: "if(a > b, x)", help: "x only while a > b", insert: "if(, )" },
];

export function useFormulas() {
  const query = useShared("formulas", () => parseResponse(api.$get()));
  watch(query.data, (list) => list && nameCalculated(list), { immediate: true });
  return query;
}

// A calculated signal can be in all that was read: charts, statistics, exports.
export function useSaveFormula() {
  return useSave(api);
}

export function useDeleteFormula() {
  return useDelete(api[":id"]);
}

export function useFormulaPreview(options: {
  run: MaybeRefOrGetter<string>;
  expression: MaybeRefOrGetter<string>;
  range: MaybeRefOrGetter<[number, number] | null>;
}) {
  const query = computed(() => {
    const range = toValue(options.range);
    return {
      run: toValue(options.run),
      expression: toValue(options.expression).trim(),
      points: "600",
      ...(range && { from: String(range[0]), to: String(range[1]) }),
    };
  });
  const preview = useQuery({
    queryKey: ["formula-preview", query],
    queryFn: () => parseResponse(api.preview.$get({ query: query.value })),
    enabled: computed(() => query.value.expression !== ""),
    placeholderData: keepPreviousData,
  });
  return { preview, error: useFailure(preview.error) };
}
