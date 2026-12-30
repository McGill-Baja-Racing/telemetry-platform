import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { type InferRequestType, type InferResponseType, parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { ask, client, useDelete, useSave, useShared } from "../../api.ts";
import { useDecimal } from "../../composables/useDecimal.ts";
import { signalLabel } from "../../signals.ts";

const api = client.api.exports;
const formatsKey = "export-formats";
export const previewKey = "csv-preview";

type Format = InferResponseType<typeof api.formats.$get>[number];
export type Draft = InferRequestType<typeof api.formats.$post>["json"] & { id?: number };
export type SheetColumn = Format["columns"][number];

export const rawLog = { id: "all", name: "Raw log" } as const;

export function useFormats() {
  return useShared(formatsKey, () => parseResponse(api.formats.$get()));
}

export function useSaveFormat() {
  return useSave(api.formats, [formatsKey, previewKey]);
}

export function useDeleteFormat() {
  return useDelete(api.formats[":id"], [formatsKey]);
}

export function csvPath(query: InferRequestType<typeof api.csv.$get>["query"]) {
  return api.csv.$path({ query: { decimal: useDecimal().value, ...query } });
}

export const times: Record<string, { label: string; heading: string }> = {
  time: { label: "Time from the start", heading: "Time (s)" },
  utc: { label: "Time of day, UTC", heading: "Time (UTC)" },
};

export function columnLabel(signal: string) {
  return times[signal]?.label ?? signalLabel(signal);
}

/** What a row per lap or sector can say of a signal over it. */
export const stats = ["mean", "max", "min"] as const;
export type Stat = (typeof stats)[number];

export function newColumn(signal: string, unit?: string, stat?: Stat): SheetColumn {
  const label = stat ? `${signalLabel(signal)} ${stat}` : signalLabel(signal);
  const heading = times[signal]?.heading ?? (unit ? `${label} (${unit})` : label);
  return { signal, heading, stat };
}

export function csvFields(line: string, decimal: "." | "," = ".") {
  const fields =
    decimal === "," ? /(?:^|;)("(?:[^"]|"")*"|[^;]*)/g : /(?:^|,)("(?:[^"]|"")*"|[^,]*)/g;
  return [...line.matchAll(fields)].map(([, field]) =>
    field.startsWith('"') ? field.slice(1, -1).replaceAll('""', '"') : field,
  );
}

async function firstLines(path: string, count: number, decimal: "." | ",", signal: AbortSignal) {
  const response = await ask(path, { signal });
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
  });
}

export function useReadings(
  query: MaybeRefOrGetter<InferRequestType<typeof api.readings.$get>["query"] | undefined>,
) {
  return useQuery({
    queryKey: ["readings", query],
    queryFn: () => parseResponse(api.readings.$get({ query: toValue(query) ?? { runs: "" } })),
    enabled: computed(() => toValue(query) !== undefined),
  });
}
