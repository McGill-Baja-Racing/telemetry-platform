import type { LiveRow, TrackPart } from "server";
import type { Outline } from "../run/run.ts";

/** The longest history the charts offer. */
const KEPT_MS = 120_000;

/** `rows` with a new one, without those too old to show. They start over if the clock went back. */
export function keptRows(rows: LiveRow[], row: LiveRow) {
  if (rows.length && row.at < rows[rows.length - 1].at) return [row];
  const first = rows.findIndex(({ at }) => at >= row.at - KEPT_MS);
  return [...(first > 0 ? rows.slice(first) : rows), row];
}

/** The last `seconds` of `rows` as charts read them: seconds before the last row, then values. */
export function liveSamples(rows: LiveRow[], seconds: number, names: string[]) {
  const now = rows.at(-1)?.at ?? 0;
  const shown = rows.filter(({ at }) => at >= now - seconds * 1000);
  return {
    time: shown.map(({ at }) => (at - now) / 1000),
    values: Object.fromEntries(
      names.map((name) => [name, shown.map(({ values }) => values[name] ?? null)]),
    ),
  };
}

/** `track` with what the server adds to it: the whole track when the page has none. */
export function grownTrack(track: Outline, { from, lat, lon, starts }: TrackPart): Outline {
  return {
    lat: [...track.lat.slice(0, from), ...lat],
    lon: [...track.lon.slice(0, from), ...lon],
    starts: [...track.starts.slice(0, from), ...starts],
  };
}
