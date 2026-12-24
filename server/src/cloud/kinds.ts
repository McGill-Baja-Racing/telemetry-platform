import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import {
  archivedRuns,
  cars,
  exportFormats,
  formulas,
  notes,
  recordings,
  signalNames,
  skippedLaps,
  teamViews,
  trackLines,
} from "../db/schema.ts";
import { formulaKey } from "../formulas/calculate.ts";
import { parseFormula } from "../formulas/expression.ts";

// biome-ignore lint/suspicious/noExplicitAny: a row of any of the tables below
export type Row = Record<string, any>;

/** Turns the id of a row of `kind` into its uid, or a uid into the id here. */
export type Translate = (kind: string, id: string | number) => string | number;

type Kind = {
  table: PgTable & { id: AnyPgColumn };
  /** Set for something typed about a run: the column of `recordings` that holds it. */
  column?: string;
  /** The row with each id of another row translated. */
  refs?: (row: Row, to: Translate) => Row;
  /** Throws on what would break this server, such as a formula that only a newer one can read. */
  check?: (row: Row) => void;
  /** Changed on both servers, the earlier version is kept too, as one more. */
  keepsBoth?: boolean;
};

function signalRef(name: string, to: Translate) {
  return name.replace(/^calc_(.+)$/, (_, id) => formulaKey(to("formulas", id)));
}

/** The signals of a view: one whose formula is deleted leaves it, rather than hold the view back. */
function viewSignals(names: string[], to: Translate) {
  return names.flatMap((name) => {
    try {
      return signalRef(name, to);
    } catch {
      return [];
    }
  });
}

/**
 * What the laptop and the online server exchange. One more takes an entry here, after the kinds its
 * rows refer to, and a trigger as in migration 0012.
 */
export const kinds: Record<string, Kind> = {
  formulas: {
    table: formulas,
    check: (row) => parseFormula(row.expression),
    keepsBoth: true,
  },
  export_formats: {
    table: exportFormats,
    refs: ({ columns, rows, ...row }, to) => ({
      ...row,
      columns: columns.map((column: Row) => ({ ...column, signal: signalRef(column.signal, to) })),
      rows: rows.signal ? { signal: signalRef(rows.signal, to) } : rows,
    }),
    keepsBoth: true,
  },
  run_names: { table: recordings, column: "name" },
  drivers: { table: recordings, column: "driver" },
  archived_runs: {
    table: archivedRuns,
    refs: (row, to) => {
      // Only so that it waits for a run that is not here yet: `sha256` is the same everywhere.
      to("recordings", row.sha256);
      return row;
    },
  },
  notes: {
    table: notes,
    refs: ({ recordingId, replyTo, ...row }, to) => ({
      ...row,
      recordingId: to("recordings", recordingId),
      replyTo: replyTo && to("notes", replyTo),
    }),
    keepsBoth: true,
  },
  track_lines: { table: trackLines },
  skipped_laps: {
    table: skippedLaps,
    refs: ({ recordingId, ...row }, to) => ({ ...row, recordingId: to("recordings", recordingId) }),
  },
  cars: { table: cars },
  signal_names: { table: signalNames },
  team_views: {
    table: teamViews,
    refs: ({ signals, ...row }, to) => ({ ...row, signals: viewSignals(signals, to) }),
  },
};
