/** The state behind a status lamp. */
export type Tone = "ok" | "warn" | "crit" | "info" | "off";

export type Option<T extends string = string> = { label: string; value: T; aside?: string };

/** `checked` makes a tick box. The menu closes on `select`, unless it prevents the event. */
export type MenuItem =
  { label: string; hint?: string; checked?: boolean; select: (event: Event) => void } | "separator";

export type Column = {
  key: string;
  label: string;
  align?: "left" | "right";
  optional?: boolean;
  sortable?: boolean;
  fill?: boolean;
};

/** Local days, such as "2026-11-08". */
export type DayRange = [string, string];

export type Sort = { key: string; descending: boolean };
