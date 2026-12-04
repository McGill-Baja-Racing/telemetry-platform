import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { type InferRequestType, type InferResponseType, parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue, watch } from "vue";
import { client, useFailure } from "../../api.ts";
import { nameCalculated } from "../../signals.ts";

const api = client.api.formulas;
const formulasKey = ["formulas"];

export type Formula = InferResponseType<typeof api.$get>[number];
export type FormulaDraft = InferRequestType<typeof api.$post>["json"] & { id?: number };

/** What a formula can use besides signals, with what each one does. */
export const formulaFunctions = [
  { name: "abs", insert: "abs()", help: "abs(x): x without its sign" },
  { name: "sqrt", insert: "sqrt()", help: "sqrt(x): the square root of x" },
  { name: "min", insert: "min(, )", help: "min(a, b): the lower of two or more values" },
  { name: "max", insert: "max(, )", help: "max(a, b): the higher of two or more values" },
  {
    name: "derivative",
    insert: "derivative()",
    help: "derivative(x): how fast x changes, per second",
  },
  {
    name: "if",
    insert: "if(, )",
    help: "if(gps_speed > 3, x): x only while the condition holds, with < <= > >=",
  },
  {
    name: "smooth",
    insert: "smooth(, 0.1)",
    help: "smooth(x, 0.1): the mean of x over 0.1 s around each sample",
  },
];

/** Every formula, and their names wherever the app names a signal. */
export function useFormulas() {
  const query = useQuery({ queryKey: formulasKey, queryFn: () => parseResponse(api.$get()) });
  watch(query.data, (list) => list && nameCalculated(list), { immediate: true });
  return query;
}

/** Runs list the calculated signals they can show, so they are read again too. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: formulasKey }),
      queryClient.invalidateQueries({ queryKey: ["recording"] }),
    ]);
}

/** Saves a new formula, or over the one with the draft's `id`. Resolves to the formula saved. */
export function useSaveFormula() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, ...json }: FormulaDraft) =>
      parseResponse(
        id === undefined
          ? api.$post({ json })
          : api[":id"].$put({ param: { id: String(id) }, json }),
      ),
    onSuccess,
  });
}

export function useDeleteFormula() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (id: number) => parseResponse(api[":id"].$delete({ param: { id: String(id) } })),
    onSuccess,
  });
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
