import type { Point } from "./run.ts";

const TRACKS = "track-lines";
const SKIPPED = "skipped-laps";

/** Skipped moments are in seconds from the start of their run. */
export function keptInBrowser(storage: Pick<Storage, "getItem">) {
  const tracks: Point[][] = JSON.parse(storage.getItem(TRACKS) ?? "[]");
  const skipped: Record<string, number[]> = JSON.parse(storage.getItem(SKIPPED) ?? "{}");
  return { tracks, skipped };
}

type Sent = { tracks: Point[][]; skipped: { run: number; at: number[] }[] };

/** The browser forgets what it kept only once the server has it. */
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
