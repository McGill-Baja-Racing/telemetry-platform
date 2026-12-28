import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { type InferRequestType, type InferResponseType, parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { client, useDelete, useSend } from "../../api.ts";
import { useDecimal } from "../../composables/useDecimal.ts";
import { signalLabel } from "../../signals.ts";

const api = client.api.exports;
const formatsKey = "export-formats";
/** Query key of the CSV preview: renaming a run or saving a format reads it again. */
export const previewKey = "csv-preview";

type Format = InferResponseType<typeof api.formats.$get>[number];
export type Draft = InferRequestType<typeof api.formats.$post>["json"] & { id?: number };
export type SheetColumn = Format["columns"][number];

/** The file with one row per reading of every signal, as the car's own logger writes it. */
export const rawLog = { id: "all", name: "Raw log" } as const;

/** The export formats that teams have saved. */
export function useFormats() {
  return useQuery({ queryKey: [formatsKey], queryFn: () => parseResponse(api.formats.$get()) });
}

/** Saves a new format, or over the one with the draft's `id`. Resolves to the format saved. */
export function useSaveFormat() {
  return useSend(
    ({ id, ...json }: Draft) =>
      parseResponse(
        id === undefined
          ? api.formats.$post({ json })
          : api.formats[":id"].$put({ param: { id: String(id) }, json }),
      ),
    [formatsKey, previewKey],
  );
}

export function useDeleteFormat() {
  return useDelete(api.formats[":id"], [formatsKey]);
}

/**
 * Downloads `runs` as CSV, or a part of a single run from `from` to `to` seconds, written for the
 * spreadsheet of this computer.
 */
export function csvPath(query: InferRequestType<typeof api.csv.$get>["query"]) {
  return api.csv.$path({ query: { decimal: useDecimal().value, ...query } });
}

/** Columns that are not signals, with their default headings. */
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

/** The fields of a CSV line, quotes removed. With a decimal comma, ";" parts them. */
export function csvFields(line: string, decimal: "." | "," = ".") {
  const fields =
    decimal === "," ? /(?:^|;)("(?:[^"]|"")*"|[^;]*)/g : /(?:^|,)("(?:[^"]|"")*"|[^,]*)/g;
  return [...line.matchAll(fields)].map(([, field]) =>
    field.startsWith('"') ? field.slice(1, -1).replaceAll('""', '"') : field,
  );
}

async function firstLines(path: string, count: number, decimal: "." | ",", signal: AbortSignal) {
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
  const lines = text.split("\r\n").slice(0, count).filter(Boolean);
  return { file, lines: lines.map((line) => csvFields(line, decimal)) };
}

const PREVIEW_ROWS = 50;

/** The file name, heading and first rows of the CSV at `path`, exactly as it downloads. */
export function useCsvPreview(
  path: MaybeRefOrGetter<string | undefined>,
  decimal: MaybeRefOrGetter<"." | ",">,
) {
  return useQuery({
    queryKey: [previewKey, path],
    queryFn: ({ signal }) =>
      firstLines(toValue(path) as string, PREVIEW_ROWS + 1, toValue(decimal), signal),
    enabled: computed(() => toValue(path) !== undefined),
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/**
 * How many readings the runs have, of one signal or of all of them. Nothing loads while `query` is
 * undefined.
 */
export function useReadings(
  query: MaybeRefOrGetter<InferRequestType<typeof api.readings.$get>["query"] | undefined>,
) {
  return useQuery({
    queryKey: ["readings", query],
    queryFn: () => parseResponse(api.readings.$get({ query: toValue(query) ?? { runs: "" } })),
    enabled: computed(() => toValue(query) !== undefined),
    staleTime: Number.POSITIVE_INFINITY,
  });
}
