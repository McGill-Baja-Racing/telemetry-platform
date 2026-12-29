import type { LiveRow, TrackPart } from "server";
import type { Outline } from "../run/run.ts";

const KEPT_MS = 120_000;

export function keptRows(rows: LiveRow[], row: LiveRow) {
  if (rows.length && row.at < rows[rows.length - 1].at) return [row];
  const first = rows.findIndex(({ at }) => at >= row.at - KEPT_MS);
  return [...(first > 0 ? rows.slice(first) : rows), row];
}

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

export function grownTrack(track: Outline, { from, lat, lon, starts }: TrackPart): Outline {
  return {
    lat: [...track.lat.slice(0, from), ...lat],
    lon: [...track.lon.slice(0, from), ...lon],
    starts: [...track.starts.slice(0, from), ...starts],
  };
}
