import { setTimeout as sleep } from "node:timers/promises";
import { messageOf, RepeatedError } from "../errors.ts";
import { exchangeSavedWork } from "./exchange.ts";
import type { Cloud } from "./online.ts";
import { exchangeRuns } from "./runs.ts";

const INTERVAL_MS = 30_000;

/** Keeps the laptop and the online server the same, whenever the online one answers. */
export function runExchange(cloud: Cloud) {
  console.info(`Exchanging runs and notes with ${cloud.url}`);
  // Side by side: a long run must not hold the notes, nor a refused note the runs.
  repeat("Runs", () => exchangeRuns(cloud));
  repeat("Notes and other saved work", () => exchangeSavedWork(cloud));
}

async function repeat(what: string, exchange: () => Promise<void>): Promise<never> {
  const failure = new RepeatedError();
  while (true) {
    try {
      await exchange();
      failure.clear();
    } catch (error) {
      if (failure.isNew(error))
        console.error(`${what} wait for the online server: ${messageOf(error)}`);
    }
    await sleep(INTERVAL_MS);
  }
}
