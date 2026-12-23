/**
 * What people save (`kinds.ts`) goes both ways between the laptop and the online server, so that
 * both end up with the same. The laptop does the work, as only it can reach the other one.
 *
 * The later version of a thing stays. When both servers changed it since they last settled, nothing
 * typed is lost: a change wins over a deletion, and the earlier of two changes is kept as one more.
 *
 * ponytail: each round reads all that is saved, 35 ms with 5,000 notes, and one change sends it all
 * again, 160 kB. Past that, ask only for what is above the last version seen.
 */
import { isDeepStrictEqual } from "node:util";
import { and, gt, isNotNull, or } from "drizzle-orm";
import { db } from "../db/index.ts";
import { savedWork } from "../db/schema.ts";
import { kinds, type Translate } from "./kinds.ts";
import { type Cloud, request, signIn } from "./online.ts";
import {
  addCopy,
  attempt,
  type Held,
  type Item,
  load,
  markSettled,
  nameOf,
  write,
} from "./saved.ts";

const PATH = "/api/saved-work";
/** A change saved here meanwhile makes the transaction fail, and the next round sees it. */
const isolated = { isolationLevel: "repeatable read" } as const;

/** `replaces` is the version the laptop saw online, 0 for none. */
export type Sent = Item & { replaces: number };
type Accepted = Pick<Item, "kind" | "uid" | "version">;
type Outcome = { item: Item; copy?: Item };
type Items = Map<string, Item>;

const byName = <T extends Item>(items: T[]) => new Map(items.map((item) => [nameOf(item), item]));

function meet(mine: Held, theirs: Item): Outcome {
  const [earlier, later] = mine.version < theirs.version ? [mine, theirs] : [theirs, mine];
  // Without a version they settled on, both come from one dump, and the later knew the earlier.
  const bothChanged = mine.settled > 0 && earlier.version > mine.settled;
  if (!bothChanged || !earlier.content || isDeepStrictEqual(earlier.content, later.content))
    return { item: later };
  if (!later.content) return { item: { ...earlier, version: later.version + 1 } };
  return { item: later, copy: kinds[mine.kind].keepsBoth ? earlier : undefined };
}

/** Undoes the deletion of a note that just got a reply, or of a formula that a new format uses. */
function keepNeeded(outcomes: Map<string, Outcome>, here: Map<string, Held>, there: Items) {
  const needed = new Set<string>();
  const need: Translate = (kind, id) => {
    needed.add(`${kind} ${id}`);
    return id;
  };
  for (const [name, { item }] of outcomes) {
    const isNew = item.version > (here.get(name)?.settled ?? 0);
    if (item.content && isNew) kinds[item.kind]?.refs?.(item.content, need);
  }
  for (const name of needed) {
    const deleted = outcomes.get(name)?.item;
    if (deleted?.content !== null) continue;
    const kept = [here.get(name), there.get(name)].find((item) => item?.content);
    if (kept) outcomes.set(name, { item: { ...kept, version: deleted.version + 1 } });
  }
}

/** What becomes of each thing that is on either server. */
function meetAll(here: Map<string, Held>, there: Items) {
  const outcomes = new Map<string, Outcome>(
    [...there, ...here].map(([name, item]) => [name, { item }]),
  );
  for (const [name, theirs] of there) {
    const mine = here.get(name);
    if (mine) outcomes.set(name, meet(mine, theirs));
  }
  keepNeeded(outcomes, here, there);
  return outcomes;
}

/** Takes in what the online server has, and gives what it must take in from here. */
function settle(online: Item[]): Promise<Sent[]> {
  return db.transaction(async (tx) => {
    const { items, ids } = await load(tx);
    const here = byName(items);
    const there = byName(online.filter(({ kind }) => kind in kinds));
    const outcomes = meetAll(here, there);

    const failed = new Set<string>();
    for (const [name, theirs] of there) {
      const mine = here.get(name);
      const { item, copy } = outcomes.get(name) as Outcome;
      const isKnown = item.version === mine?.version;
      if (isKnown ? mine.settled === theirs.version : !mine && !item.content) continue;
      const done = await attempt(tx, async (tx) => {
        if (copy) await addCopy(tx, ids, copy);
        if (isKnown) await markSettled(tx, item, theirs.version);
        else await write(tx, ids, item, theirs.version);
      });
      if (!done) failed.add(name);
    }

    return (await load(tx)).items.flatMap(({ settled: _, ...item }) => {
      const name = nameOf(item);
      const replaces = there.get(name)?.version ?? 0;
      const isNews = item.version > replaces && (item.content !== null || replaces > 0);
      return isNews && !failed.has(name) ? [{ ...item, replaces }] : [];
    });
  }, isolated);
}

/** On the online server: takes in what the laptop sends, except what changed since it looked. */
export function accept(sent: Sent[]): Promise<Accepted[]> {
  return db.transaction(async (tx) => {
    const { items, ids } = await load(tx);
    const held = byName(items);
    const accepted: Accepted[] = [];
    for (const { replaces, ...item } of sent) {
      const { kind, uid, version } = item;
      const current = held.get(nameOf(item))?.version ?? 0;
      const isTaken =
        current === version ||
        (current === replaces && (await attempt(tx, (tx) => write(tx, ids, item, version))));
      if (isTaken) accepted.push({ kind, uid, version });
    }
    return accepted;
  }, isolated);
}

export const readSavedWork = () =>
  db.transaction(
    async (tx) => (await load(tx)).items.map(({ settled: _, ...item }): Item => item),
    isolated,
  );

/** What the online server last answered, which it does not send again while nothing changes. */
let seen: { etag: string; items: Item[] } = { etag: "", items: [] };

async function readOnline(cloud: Cloud, cookie: string) {
  const headers = { cookie, "if-none-match": seen.etag };
  const response = await request(cloud, PATH, { headers });
  if (response.status !== 304) {
    seen = {
      etag: response.headers.get("etag") ?? "",
      items: (await response.json()) as Item[],
    };
  }
  return seen.items;
}

let waiting = 0;
/** How many changes made here the online server did not have after the last round. */
export const waitingChanges = () => waiting;

/** Ends with the same work saved on both servers. Cut anywhere, the next round does the rest. */
export async function exchangeSavedWork(cloud: Cloud) {
  try {
    if (cloud.isCarBusy()) return;
    const cookie = await signIn(cloud);
    const sent = await settle(await readOnline(cloud, cookie));
    if (sent.length === 0) return;
    const response = await request(cloud, PATH, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(sent),
    });
    const accepted = (await response.json()) as Accepted[];
    await db.transaction(async (tx) => {
      for (const item of accepted) await markSettled(tx, item, item.version);
    });
  } finally {
    // What was deleted before it ever went online has nothing to send.
    const isKnown = or(isNotNull(savedWork.rowId), gt(savedWork.settled, 0));
    waiting = await db.$count(savedWork, and(gt(savedWork.version, savedWork.settled), isKnown));
  }
}
