/**
 * The state behind a status lamp. A node's state maps to it: sending is `ok`, waiting is `warn`,
 * offline is `crit`, disabled is `off`.
 */
export type Tone = "ok" | "warn" | "crit" | "info" | "off";

/** `aside` ends an option's row. */
export type Option<T extends string = string> = { label: string; value: T; aside?: string };

/**
 * An entry of a menu: an action, or a line between groups. `checked` makes it a tick box. The menu
 * closes on `select`, unless it prevents the event.
 */
export type MenuItem =
  { label: string; hint?: string; checked?: boolean; select: (event: Event) => void } | "separator";

export type Column = {
  key: string;
  label: string;
  align?: "left" | "right";
  optional?: boolean;
  sortable?: boolean;
  /** Takes the room left, and cuts its text with an ellipsis rather than widen the table. */
  fill?: boolean;
};

/** The first and last of the days picked, as local days such as "2026-11-08". */
export type DayRange = [string, string];

/** The column a table is sorted by. */
export type Sort = { key: string; descending: boolean };
