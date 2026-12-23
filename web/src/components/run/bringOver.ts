import type { Point } from "./run.ts";

/** Where a browser kept the lines of its tracks and its skipped laps before the server did. */
const TRACKS = "track-lines";
const SKIPPED = "skipped-laps";

/** The lines of each track, and the skipped moments of each run in seconds from its start. */
export function keptInBrowser(storage: Pick<Storage, "getItem">) {
  const tracks: Point[][] = JSON.parse(storage.getItem(TRACKS) ?? "[]");
  const skipped: Record<string, number[]> = JSON.parse(storage.getItem(SKIPPED) ?? "{}");
  return { tracks, skipped };
}

type Sent = { tracks: Point[][]; skipped: { run: number; at: number[] }[] };

/** Gives the server what the browser kept. The browser forgets it only once the server has it. */
export async function bringOver(
  storage: Pick<Storage, "getItem" | "removeItem">,
  send: (kept: Sent) => Promise<unknown>,
) {
  const { tracks, skipped } = keptInBrowser(storage);
  const runs = Object.entries(skipped).map(([run, at]) => ({ run: Number(run), at }));
  if (tracks.length || runs.length) await send({ tracks, skipped: runs });
  storage.removeItem(TRACKS);
  storage.removeItem(SKIPPED);
}
