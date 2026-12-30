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

const rowId = () => integer().primaryKey().generatedAlwaysAsIdentity();
const ofRun = () =>
  integer()
    .notNull()
    .references(() => recordings.id, { onDelete: "cascade" });

export const recordings = pgTable("recordings", {
  id: rowId(),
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
  /** Only on the laptop: whether the online server had the run when it last answered. */
  online: boolean().notNull().default(false),
});

/** No foreign key on `recordingId`: checking it slowed imports 3×. */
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

/** Written at import, so that a chart of a long range does not read every sample. */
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

/** `signal` is a name, `time` (seconds from the start of the run) or `utc` (time of day). */
export const exportFormats = pgTable("export_formats", {
  id: rowId(),
  name: text().notNull(),
  team: text().notNull(),
  /** `stat` is for a row per lap or sector, where none means the mean. */
  columns: jsonb()
    .$type<{ signal: string; heading: string; stat?: "mean" | "max" | "min" }[]>()
    .notNull(),
  rows: jsonb().$type<{ hz: number } | { signal: string } | { per: "lap" | "sector" }>().notNull(),
});

export const formulas = pgTable("formulas", {
  id: rowId(),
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
    id: rowId(),
    recordingId: ofRun(),
    replyTo: integer().references((): AnyPgColumn => notes.id, { onDelete: "cascade" }),
    /** Seconds from the start of the run. Null for the whole run, and for a reply. */
    at: doublePrecision(),
    ...writtenColumns(),
  },
  (table) => [index().on(table.recordingId), index().on(table.replyTo)],
);

export const marks = pgTable("marks", {
  id: rowId(),
  log: text().notNull(),
  /** The car's clock: milliseconds since it powered on. */
  carMs: integer().notNull(),
  ...writtenColumns(),
  noteId: integer().references(() => notes.id, { onDelete: "cascade" }),
});

/** The start line first, then the sector lines. */
export const trackLines = pgTable("track_lines", {
  id: rowId(),
  lines: jsonb().$type<{ lat: number; lon: number }[]>().notNull(),
  /** A start line the server found, for the runs that pass none of the team's. */
  found: boolean().notNull().default(false),
  /** Tells which of two tracks is older, where ids differ between the laptop and online. */
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * A moment inside the lap, which holds when a line moves. Skipped on both servers, it has two rows.
 */
export const skippedLaps = pgTable(
  "skipped_laps",
  {
    id: rowId(),
    recordingId: ofRun(),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [index().on(table.recordingId)],
);

/**
 * A run brought back keeps its row: between two servers, a deletion loses to the change it undoes.
 */
export const archivedRuns = pgTable("archived_runs", {
  id: rowId(),
  sha256: text()
    .notNull()
    .unique()
    .references(() => recordings.sha256, { onDelete: "cascade" }),
  archived: boolean().notNull(),
});

export const cars = pgTable("cars", {
  id: rowId(),
  number: text().notNull(),
  name: text().notNull(),
  /** The first day of its runs. The oldest car has those before it too. */
  since: date().notNull(),
});

/** Null leaves it to `web/src/signals.ts`. */
export const signalNames = pgTable("signal_names", {
  id: rowId(),
  /** The signal's name on the car, or `node/` then the board's. */
  key: text().notNull().unique(),
  label: text(),
  /** Signals with the same one share a chart. */
  chart: text(),
  digits: smallint(),
});

export const teamViews = pgTable("team_views", {
  id: rowId(),
  /** The team. */
  key: text().notNull().unique(),
  signals: jsonb().$type<string[]>().notNull(),
  /** By the chart's title. */
  charts: jsonb()
    .$type<Record<string, { y?: [number, number]; smoothing?: number; frequency?: boolean }>>()
    .notNull(),
});

/** Filled by triggers, whatever changes a row, for `src/cloud/exchange.ts`. */
export const savedWork = pgTable(
  "saved_work",
  {
    kind: text().notNull(),
    /** The same on both servers, where a row's id is not: a run's `sha256`, or a `key`. */
    uid: text().notNull(),
    /** Null once deleted. */
    rowId: integer(),
    /** Milliseconds since 1970, always above the version before, whatever the clock says. */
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
    recordingId: ofRun(),
  },
  (table) => [primaryKey({ columns: [table.name, table.sizeBytes] })],
);
