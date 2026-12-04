import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  type PgColumnBuilderBase,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const recordings = pgTable("recordings", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  /** Identifies a log even after it is renamed on the master. */
  sha256: text().notNull().unique(),
  startedAt: timestamp({ withTimezone: true }).notNull(),
  endedAt: timestamp({ withTimezone: true }).notNull(),
  /** False without a GPS fix: times then count from 1970-01-01, when the master powered on. */
  gpsTime: boolean().notNull(),
  sampleCount: integer().notNull(),
  importedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * A TimescaleDB hypertable of values by time, recording and signal. No foreign key on
 * `recordingId`: checking it slowed imports 3×.
 */
function signalTable<Name extends string, Columns extends Record<string, PgColumnBuilderBase>>(
  name: Name,
  columns: Columns,
) {
  return pgTable(
    name,
    {
      time: timestamp({ withTimezone: true }).notNull(),
      recordingId: integer().notNull(),
      canId: smallint().notNull(),
      ...columns,
    },
    (table) => [index().on(table.recordingId, table.canId, table.time)],
  );
}

export const samples = signalTable("samples", { value: doublePrecision().notNull() });

/**
 * The lowest and highest value of each signal in each second of a recording, written at import:
 * charts of long ranges read these rather than every sample.
 */
export const sampleSeconds = signalTable("sample_seconds", {
  min: doublePrecision().notNull(),
  max: doublePrecision().notNull(),
  /** Whether the lowest value came before the highest. */
  minFirst: boolean().notNull(),
});

export const signals = pgTable("signals", {
  canId: smallint().primaryKey(),
  name: text().notNull(),
  node: text().notNull(),
  units: text().notNull(),
});

/**
 * A CSV a team downloads again and again. `signal` is a signal's name, or `time` (seconds from the
 * start of the run) or `utc` (time of day).
 */
export const exportFormats = pgTable("export_formats", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  team: text().notNull(),
  columns: jsonb().$type<{ signal: string; heading: string }[]>().notNull(),
  /** A row `hz` times a second, or one per sample of `signal`. */
  rows: jsonb().$type<{ hz: number } | { signal: string }>().notNull(),
});

/** A calculated signal, such as a CVT ratio: a formula over the car's signals, for the whole club. */
export const formulas = pgTable("formulas", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  expression: text().notNull(),
  units: text().notNull(),
  team: text().notNull(),
});

/** Lets the collector skip logs it already downloaded. */
export const masterLogs = pgTable(
  "master_logs",
  {
    name: text().notNull(),
    sizeBytes: bigint({ mode: "number" }).notNull(),
    recordingId: integer()
      .notNull()
      .references(() => recordings.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.name, table.sizeBytes] })],
);
