/**
 * Every run goes to both the laptop and the online server, whichever got it first. The laptop does
 * the work, as only it can reach the other one: it compares the runs each has, sends the ones missing
 * there and fetches the ones missing here, as logs rebuilt from their samples. After a cut, the next
 * round goes on from what has arrived.
 */
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { desc, eq, not } from "drizzle-orm";
import { db, sql } from "../db/index.ts";
import { recordings, signals } from "../db/schema.ts";
import { env } from "../env.ts";
import { idleWatch } from "../idle.ts";
import { UNKNOWN_NODE } from "../recordings/import.ts";
import { importRebuilt, rebuiltLog } from "../recordings/rebuild.ts";
import { receive, received } from "../recordings/transit.ts";
import { type Cloud, Refused, readUnlessSame, request, signIn } from "./online.ts";

const PATH = "/api/shared-runs";

type SharedRuns = Awaited<ReturnType<typeof readSharedRuns>>;
type SharedRun = SharedRuns["runs"][number];

/** The runs of this server, the last imported first, and its signals. */
export async function readSharedRuns() {
  const runs = await db
    .select({
      sha256: recordings.sha256,
      name: recordings.name,
      importedAt: recordings.importedAt,
    })
    .from(recordings)
    .orderBy(desc(recordings.id));
  return { runs, signals: await db.select().from(signals).orderBy(signals.canId) };
}

let toFetch = 0;

/** How many runs the online server does not have yet, and how many it has that are not here yet. */
export async function waitingRuns() {
  if (!env.CLOUD_URL) return { toSend: 0, toFetch: 0 };
  return { toSend: await db.$count(recordings, not(recordings.online)), toFetch };
}

/** Ends with the same runs on both servers. One that fails does not hold the others. */
export async function exchangeRuns(cloud: Cloud) {
  if (cloud.isCarBusy()) return;
  const cookie = await signIn(cloud);
  const online = await readUnlessSame<SharedRuns>(cloud, cookie, PATH);
  const there = online.runs.map((run) => run.sha256);
  await sql`update recordings set online = not online where online <> (sha256 = any(${there}))`;

  const here = await readSharedRuns();
  const known = new Set(here.runs.map((run) => run.sha256));
  const missing = online.runs.filter((run) => !known.has(run.sha256));
  toFetch = missing.length;

  const waiting = await db
    .select()
    .from(recordings)
    .where(not(recordings.online))
    .orderBy(desc(recordings.id));
  if (waiting.length > 0) {
    await request(cloud, "/api/uploads/signals", {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(here.signals),
    });
  }

  const names = newNames(here, online);
  const exchanges = [
    ...waiting.map((run) => ({ ...run, pass: () => send(cloud, cookie, run) })),
    ...missing.map((run) => ({ ...run, pass: () => fetchRun(cloud, cookie, run, names) })),
  ];
  let refused: unknown;
  for (const { sha256, pass } of exchanges) {
    if (cloud.isCarBusy()) return;
    try {
      await pass();
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      refused ??= error;
      continue;
    }
    await db.update(recordings).set({ online: true }).where(eq(recordings.sha256, sha256));
  }
  if (refused) throw refused;
}

/** The names of signals that only the online server knows: here, they come from the car first. */
function newNames(here: SharedRuns, online: SharedRuns) {
  const named = ({ signals }: SharedRuns) => signals.filter(({ node }) => node !== UNKNOWN_NODE);
  const known = new Set(named(here).map(({ canId }) => canId));
  return new Map(
    named(online)
      .filter(({ canId }) => !known.has(canId))
      .map(({ canId, ...signal }) => [canId, signal]),
  );
}

async function send(cloud: Cloud, cookie: string, run: typeof recordings.$inferSelect) {
  const { sha256, name, importedAt } = run;
  const log = await rebuiltLog(run).catch((cause) => {
    throw new Refused(`${name} could not be read`, { cause });
  });
  const answer = await request(cloud, `/api/uploads/${sha256}`, { headers: { cookie } });
  const from = ((await answer.json()) as { received: number }).received;
  const idle = idleWatch();
  const rest = Readable.from(idle.watch(createReadStream(log, { start: from })));
  const query = new URLSearchParams({
    name,
    from: String(from),
    importedAt: importedAt.toISOString(),
  });
  await request(cloud, `${PATH}/${sha256}?${query}`, {
    method: "PUT",
    headers: { cookie },
    body: Readable.toWeb(rest),
    duplex: "half",
    signal: idle.signal,
  } as RequestInit);
  console.info(`Sent ${name}`);
}

async function fetchRun(
  cloud: Cloud,
  cookie: string,
  { sha256, name, importedAt }: SharedRun,
  signals: ReturnType<typeof newNames>,
) {
  const from = await received(sha256);
  const idle = idleWatch();
  const { body } = await request(cloud, `${PATH}/${sha256}?from=${from}`, {
    headers: { cookie },
    signal: idle.signal,
  });
  const log = await receive(sha256, from, idle.watch(body ?? new Blob([]).stream()));
  const run = { sha256, importedAt: new Date(importedAt) };
  await importRebuilt(name, run, signals, log).catch((cause) => {
    throw new Refused(`${name} was not imported`, { cause });
  });
  toFetch--;
  console.info(`Fetched ${name}`);
}
