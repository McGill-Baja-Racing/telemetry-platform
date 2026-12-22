import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { type InferRequestType, type InferResponseType, parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { client } from "../../api.ts";
import { signalLabel } from "../../signals.ts";

const api = client.api.exports;
const formatsKey = ["export-formats"];
/** Its file name has the run's name, and its rows the format's columns. */
export const previewKey = ["csv-preview"];

export type Format = InferResponseType<typeof api.formats.$get>[number];
export type Draft = InferRequestType<typeof api.formats.$post>["json"] & { id?: number };

/** The CSV every run has: one row per sample, as the logger writes it. */
export const allSignals = {
  id: "all",
  name: "All signals",
  detail: "Every sample of every signal, one per row, as the logger writes it",
} as const;

export function useFormats() {
  return useQuery({ queryKey: formatsKey, queryFn: () => parseResponse(api.formats.$get()) });
}

/** Saves a new format, or over the one with the draft's `id`. Resolves to the format saved. */
export function useSaveFormat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...json }: Draft) =>
      parseResponse(
        id === undefined
          ? api.formats.$post({ json })
          : api.formats[":id"].$put({ param: { id: String(id) }, json }),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: previewKey });
      return queryClient.invalidateQueries({ queryKey: formatsKey });
    },
  });
}

export function useDeleteFormat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      parseResponse(api.formats[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: formatsKey }),
  });
}

/** Downloads `runs` as CSV, or a part of a single run from `from` to `to` seconds. */
export function csvPath(query: InferRequestType<typeof api.csv.$get>["query"]) {
  return api.csv.$path({ query });
}

/** Such as "100 rows a second", or "a row per Engine speed sample". */
export function rowsText(rows: Format["rows"]) {
  return "hz" in rows ? `${rows.hz} rows a second` : `a row per ${signalLabel(rows.signal)} sample`;
}

/** The pseudo-signals a column can show instead of a signal, with their default headings. */
export const times: Record<string, { label: string; heading: string }> = {
  time: { label: "Time from the start", heading: "Time (s)" },
  utc: { label: "Time of day, UTC", heading: "Time (UTC)" },
};

/** A column's signal for people, such as "Acceleration X" or "Time of day, UTC". */
export function columnLabel(signal: string) {
  return times[signal]?.label ?? signalLabel(signal);
}

/** A column for `signal`, headed with its label and unit, such as "Acceleration X (g)". */
export function newColumn(signal: string, unit?: string) {
  const heading =
    times[signal]?.heading ?? (unit ? `${signalLabel(signal)} (${unit})` : signalLabel(signal));
  return { signal, heading };
}

/** The fields of a CSV line, quotes removed. */
export function csvFields(line: string) {
  return [...line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map(([, field]) =>
    field.startsWith('"') ? field.slice(1, -1).replaceAll('""', '"') : field,
  );
}

/**
 * The name the server gives the CSV and its first `count` lines, read from the start of its
 * download, which is then cancelled.
 */
async function firstLines(path: string, count: number, signal: AbortSignal) {
  const response = await fetch(path, { signal });
  if (!response.ok || !response.body) {
    const { error } = await response.json().catch(() => ({}));
    throw new Error(typeof error === "string" ? error : `The server answered ${response.status}`);
  }
  const file = response.headers.get("content-disposition")?.match(/filename="(.+)"/)?.[1];
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  while (text.split("\r\n").length <= count) {
    const { value, done } = await reader.read();
    if (done) break;
    text += value;
  }
  await reader.cancel();
  return { file, lines: text.split("\r\n").slice(0, count).filter(Boolean).map(csvFields) };
}

/** The file name, heading and first rows of the CSV at `path`, exactly as it downloads. */
export function useCsvPreview(path: MaybeRefOrGetter<string | undefined>) {
  return useQuery({
    queryKey: [...previewKey, path],
    queryFn: ({ signal }) => firstLines(toValue(path) as string, 13, signal),
    enabled: computed(() => toValue(path) !== undefined),
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
  });
}
