import { useLocalStorage } from "@vueuse/core";
import { computed, type MaybeRefOrGetter, ref, toValue } from "vue";
import { isReadable } from "../../signals.ts";
import { useRunViews } from "../run/views.ts";
import { type Draft, newColumn, rawLog, times, useFormats } from "./formats.ts";

type Recorded = { name: string; node: string; units: string };

/**
 * What the file is made of: its columns, and when it has a row. It has the `id` and the team of the
 * saved format it comes from. A `raw` one has every reading as logged, whatever its columns.
 */
export type Sheet = Pick<Draft, "id" | "name" | "columns" | "rows"> & {
  key: string;
  team?: string;
  raw?: boolean;
};

/** Whether the file has a signal to show, more than the time. */
export const hasSignal = ({ columns }: Sheet) => columns.some(({ signal }) => !times[signal]);

/** The sheets that need no saved format, from the signals of a run and those on its charts. */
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
  const raw: Sheet = { ...every, key: rawLog.id, name: rawLog.name, raw: true };
  return { charts, every, raw };
}

const EDITED = "edited";

/**
 * The sheet of the Export page: the one this browser picked last, until `edit` changes it. A saved
 * format changes for the team only once saved again. `sheet` is undefined until `recorded`, the
 * signals of the run, and the saved formats are read.
 */
export function useSheet(recorded: MaybeRefOrGetter<Recorded[] | undefined>) {
  const { view } = useRunViews();
  const formats = useFormats();
  const sheets = computed((): Sheet[] => {
    const signals = toValue(recorded);
    if (!signals || formats.isPending.value) return [];
    const { charts, every, raw } = builtInSheets(signals, view.value.signals);
    const saved = (formats.data.value ?? []).map((format) => ({
      ...format,
      key: String(format.id),
    }));
    return [charts, every, ...saved, raw];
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
