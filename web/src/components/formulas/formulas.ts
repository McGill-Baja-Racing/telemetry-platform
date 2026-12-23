import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { type InferRequestType, type InferResponseType, parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue, watch } from "vue";
import { client, useFailure, useSend } from "../../api.ts";
import { nameCalculated } from "../../signals.ts";

const api = client.api.formulas;
/** Runs and the car list the calculated signals they can show, so they are read again too. */
const changed = ["formulas", "recording", "live-signals"];

export type Formula = InferResponseType<typeof api.$get>[number];
export type FormulaDraft = InferRequestType<typeof api.$post>["json"] & { id?: number };

/** What a formula can use besides signals: how to call it, what that gives, and what to insert. */
export const formulaFunctions = [
  { call: "abs(x)", help: "x without its sign", insert: "abs()" },
  { call: "sqrt(x)", help: "square root of x", insert: "sqrt()" },
  { call: "min(a, b)", help: "the lower one", insert: "min(, )" },
  { call: "max(a, b)", help: "the higher one", insert: "max(, )" },
  { call: "derivative(x)", help: "change per second", insert: "derivative()" },
  { call: "smooth(x, 0.1)", help: "mean over 0.1 s", insert: "smooth(, 0.1)" },
  { call: "if(a > b, x)", help: "x only while a > b", insert: "if(, )" },
];

/** Every formula, and their names wherever the app names a signal. */
export function useFormulas() {
  const query = useQuery({ queryKey: ["formulas"], queryFn: () => parseResponse(api.$get()) });
  watch(query.data, (list) => list && nameCalculated(list), { immediate: true });
  return query;
}

/** Saves a new formula, or over the one with the draft's `id`. Resolves to the formula saved. */
export function useSaveFormula() {
  return useSend(
    ({ id, ...json }: FormulaDraft) =>
      parseResponse(
        id === undefined
          ? api.$post({ json })
          : api[":id"].$put({ param: { id: String(id) }, json }),
      ),
    changed,
  );
}

export function useDeleteFormula() {
  return useSend(
    (id: number) => parseResponse(api[":id"].$delete({ param: { id: String(id) } })),
    changed,
  );
}

/** A formula as typed, over a run from `from` to `to` seconds, or why it cannot be calculated. */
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
    retry: false,
  });
  return { preview, error: useFailure(preview.error) };
}
