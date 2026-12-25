import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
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
  sha256: text().notNull().unique(),
  /** Health events that the car kept from before the run have samples earlier than this. */
  startedAt: timestamp({ withTimezone: true }).notNull(),
  endedAt: timestamp({ withTimezone: true }).notNull(),
  /** False without a GPS fix: times then count from 1970-01-01, when the master powered on. */
  gpsTime: boolean().notNull(),
  sampleCount: integer().notNull(),
  importedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  driver: text(),
  /** On the laptop, whether the online server had the run when it last answered. */
  online: boolean().notNull().default(false),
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
  minFirst: boolean().notNull(),
});

export const signals = pgTable("signals", {
  canId: smallint().primaryKey(),
  name: text().notNull(),
  node: text().notNull(),
  units: text().notNull(),
});

/**
 * `signal` is a signal's name, or `time` (seconds from the start of the run) or `utc` (time of
 * day).
 */
export const exportFormats = pgTable("export_formats", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  team: text().notNull(),
  columns: jsonb().$type<{ signal: string; heading: string }[]>().notNull(),
  rows: jsonb().$type<{ hz: number } | { signal: string }>().notNull(),
});

export const formulas = pgTable("formulas", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  expression: text().notNull(),
  units: text().notNull(),
  team: text().notNull(),
});

const writtenColumns = () => ({
  text: text().notNull(),
  team: text().notNull(),
  author: text().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const notes = pgTable(
  "notes",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    recordingId: integer()
      .notNull()
      .references(() => recordings.id, { onDelete: "cascade" }),
    replyTo: integer().references((): AnyPgColumn => notes.id, { onDelete: "cascade" }),
    /** Seconds from the start of the run, null for the whole run and for a reply. */
    at: doublePrecision(),
    ...writtenColumns(),
  },
  (table) => [index().on(table.recordingId), index().on(table.replyTo)],
);

export const marks = pgTable("marks", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  log: text().notNull(),
  /** The car's clock then, as in the log: milliseconds since it powered on. */
  carMs: integer().notNull(),
  ...writtenColumns(),
  /** Set once the note is made, so a mark never gives two. */
  noteId: integer().references(() => notes.id, { onDelete: "cascade" }),
});

/** The start line first, then the sector lines. */
export const trackLines = pgTable("track_lines", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  lines: jsonb().$type<{ lat: number; lon: number }[]>().notNull(),
  /** A start line the server found, for the runs that pass none of the team's. */
  found: boolean().notNull().default(false),
  /** Says which of two tracks is older, the same on the laptop and online, unlike the ids. */
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * A moment inside a lap left out of the best times, so that the lap keeps its mark when a line
 * moves. Nothing is unique: the same lap skipped on the laptop and online before they meet makes
 * two rows.
 */
export const skippedLaps = pgTable(
  "skipped_laps",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    recordingId: integer()
      .notNull()
      .references(() => recordings.id, { onDelete: "cascade" }),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [index().on(table.recordingId)],
);

/**
 * An archived run is left out of the lists and nothing of it is deleted. One brought back keeps its
 * row, so that the last decision wins between laptop and online: a deletion would lose to the
 * change it undoes.
 */
export const archivedRuns = pgTable("archived_runs", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  sha256: text()
    .notNull()
    .unique()
    .references(() => recordings.sha256, { onDelete: "cascade" }),
  archived: boolean().notNull(),
});

/** A run belongs to the car in use on its day: the last one to start by then. */
export const cars = pgTable("cars", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  /** Empty until the car gets one. */
  number: text().notNull(),
  name: text().notNull(),
  /** The first day of its runs. The oldest car has those before it too. */
  since: date().notNull(),
});

/** Null leaves it to `web/src/signals.ts`. */
export const signalNames = pgTable("signal_names", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  /** The signal's name on the car, or `node/` then the board's. */
  key: text().notNull().unique(),
  label: text(),
  /** Signals with the same one share a chart. */
  chart: text(),
  digits: smallint(),
});

export const teamViews = pgTable("team_views", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  /** The team. */
  key: text().notNull().unique(),
  signals: jsonb().$type<string[]>().notNull(),
  /** How each chart is drawn, by its title. */
  charts: jsonb()
    .$type<Record<string, { y?: [number, number]; smoothing?: number; frequency?: boolean }>>()
    .notNull(),
});

/**
 * What the two servers know of each saved thing (`src/cloud/exchange.ts`). Triggers fill it,
 * whatever changes a row.
 */
export const savedWork = pgTable(
  "saved_work",
  {
    kind: text().notNull(),
    /** The same on both servers, where a row's id is not: a run's `sha256`, or a `key`. */
    uid: text().notNull(),
    /** Null once deleted. */
    rowId: integer(),
    /** The last change, in ms since 1970, always above the one before whatever the clock says. */
    version: bigint({ mode: "number" }).notNull(),
    /** On the laptop, the version last settled with the online server, or 0. */
    settled: bigint({ mode: "number" }).notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.kind, table.uid] })],
);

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
