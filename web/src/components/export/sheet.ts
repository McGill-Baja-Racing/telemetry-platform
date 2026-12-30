import { useLocalStorage } from "@vueuse/core";
import { computed, type MaybeRefOrGetter, ref, toValue } from "vue";
import { isReadable } from "../../signals.ts";
import { useRunViews } from "../run/views.ts";
import { type Draft, newColumn, rawLog, times, useFormats } from "./formats.ts";

type Recorded = { name: string; node: string; units: string };

/** A `raw` sheet has every reading as logged, whatever its columns. */
export type Sheet = Pick<Draft, "id" | "name" | "columns" | "rows"> & {
  key: string;
  team?: string;
  raw?: boolean;
};

/** Lap and sector times are worth a file without any signal. */
export const hasData = ({ columns, rows }: Sheet) =>
  "per" in rows || columns.some(({ signal }) => !times[signal]);

export function builtInSheets(recorded: Recorded[], charted: string[]) {
  const signals = recorded.filter(isReadable);
  const columnsOf = (list: Recorded[]) => list.map(({ name, units }) => newColumn(name, units));
  const rows = { hz: 10 };
  const shown = signals.filter(({ name }) => charted.includes(name));
  const charts: Sheet = {
    key: "charts",
    name: "On the charts",
    columns: [newColumn("time"), ...columnsOf(shown)],
    rows,
  };
  const every: Sheet = {
    key: "every",
    name: "Every signal",
    columns: [newColumn("time"), newColumn("utc"), ...columnsOf(signals)],
    rows,
  };
  const figures = [newColumn("gps_speed", "km/h", "mean")];
  const lap: Sheet = { key: "lap", name: "Lap times", columns: figures, rows: { per: "lap" } };
  const sector: Sheet = {
    key: "sector",
    name: "Sector times",
    columns: figures,
    rows: { per: "sector" },
  };
  const raw: Sheet = { ...every, key: rawLog.id, name: rawLog.name, raw: true };
  return { charts, every, lap, sector, raw };
}

const EDITED = "edited";

/** `sheet` is undefined until `recorded` and the saved formats are read. */
export function useSheet(recorded: MaybeRefOrGetter<Recorded[] | undefined>) {
  const { view } = useRunViews();
  const formats = useFormats();
  const sheets = computed((): Sheet[] => {
    const signals = toValue(recorded);
    if (!signals || formats.isPending.value) return [];
    const { raw, ...others } = builtInSheets(signals, view.value.signals);
    const saved = (formats.data.value ?? []).map((format) => ({
      ...format,
      key: String(format.id),
    }));
    return [...Object.values(others), ...saved, raw];
  });

  const key = useLocalStorage("export-sheet", "charts");
  const edited = ref<Sheet>();
  const sheet = computed(
    () => edited.value ?? sheets.value.find((each) => each.key === key.value) ?? sheets.value[0],
  );
  function edit(change: Partial<Pick<Sheet, "columns" | "rows">>) {
    if (sheet.value) edited.value = { ...sheet.value, key: EDITED, ...change };
  }

  const picked = computed({
    get: () => sheet.value?.key ?? "",
    set: (next) => {
      if (next === EDITED) return;
      key.value = next;
      edited.value = undefined;
    },
  });
  const options = computed(() => {
    const list = sheets.value.map(({ key, name, team }) => ({
      value: key,
      label: name,
      aside: team,
    }));
    if (!edited.value) return list;
    return [{ value: EDITED, label: `${edited.value.name}, edited`, aside: "" }, ...list];
  });
  return { sheet, picked, options, edit };
}
