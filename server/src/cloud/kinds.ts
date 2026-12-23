import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import {
  exportFormats,
  formulas,
  notes,
  recordings,
  skippedLaps,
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

/**
 * What the laptop and the online server exchange. One more takes an entry here, after the kinds its
 * rows refer to, and a trigger as in migration 0011.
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
};
