import type { LivePlace } from "server";
import { formatClock } from "../../format.ts";

/** A row comes twice a second, even from a silent car: later than this, the server is out of reach. */
const LATE_SECONDS = 2;

/**
 * What the car does, in words: "Driving", "Stopped for 2:13", or how long ago it was last seen, for
 * a place that is not where it is now. `silentSeconds` is since the server last sent that place.
 */
export function whereabouts({ age, lost, stopped }: LivePlace, silentSeconds = 0) {
  const source = silentSeconds > LATE_SECONDS ? "car" : lost;
  if (source) {
    const seconds = formatClock(age + silentSeconds, false);
    return {
      words: `No ${source === "gps" ? "GPS" : "data"} for ${seconds}`,
      lastSeen: stopped ? "Stopped when last seen" : "Driving when last seen",
    };
  }
  if (!stopped) return { words: "Driving" };
  const { seconds, atLeast } = stopped;
  return { words: `Stopped for ${atLeast ? "at least " : ""}${formatClock(seconds, false)}` };
}
