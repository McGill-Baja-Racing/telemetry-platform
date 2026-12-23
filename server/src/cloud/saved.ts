import { and, eq, getTableColumns, or, sql } from "drizzle-orm";
import type { db } from "../db/index.ts";
import { recordings, savedWork } from "../db/schema.ts";
import { messageOf } from "../errors.ts";
import { kinds, type Row, type Translate } from "./kinds.ts";

/** A thing people saved, as it reads on both servers: ids of rows are uids. */
export type Item = {
  kind: string;
  uid: string;
  version: number;
  /** Null once deleted. */
  content: Row | null;
};

export type Held = Item & { settled: number };

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The id here of the row of each thing, and of each run, by `nameOf`. */
type Ids = Map<string, number | null>;

export const nameOf = ({ kind, uid }: Pick<Item, "kind" | "uid">) => `${kind} ${uid}`;

/** What an item refers to is not here, such as the run of a note that is still being sent. */
class NotHere extends Error {}

/** All that is saved here, each thing after the ones it refers to. */
export async function load(tx: Tx) {
  const tracked = await tx.select().from(savedWork).orderBy(sql`${savedWork.rowId} nulls first`);
  const runs = await tx
    .select({ kind: sql<string>`'recordings'`, uid: recordings.sha256, rowId: recordings.id })
    .from(recordings);
  const known = [...runs, ...tracked];
  const ids: Ids = new Map(known.map((thing) => [nameOf(thing), thing.rowId]));
  const uids = new Map(known.map(({ kind, uid, rowId }) => [`${kind} ${rowId}`, uid]));
  const toUid: Translate = (kind, id) => uids.get(`${kind} ${id}`) ?? id;

  const items: Held[] = [];
  for (const [name, { table, column, refs }] of Object.entries(kinds)) {
    const rows = new Map(
      (await tx.select().from(table)).map(({ id, ...row }: Row) => [
        id,
        column ? { [column]: row[column] } : refs ? refs(row, toUid) : row,
      ]),
    );
    for (const { kind, rowId, ...thing } of tracked) {
      if (kind !== name || (rowId !== null && !rows.has(rowId))) continue;
      // As JSON, so that a time read here compares with one that was sent.
      const content = JSON.parse(JSON.stringify(rows.get(rowId) ?? null));
      items.push({ kind, ...thing, content });
    }
  }
  return { items, ids };
}

/** Writes `content` in the row of a thing, or in a new one, and gives the row's id. */
async function put(tx: Tx, ids: Ids, kind: string, uid: string, content: Row) {
  const { table, column, refs, check } = kinds[kind];
  const toId: Translate = (kind, uid) => {
    const id = ids.get(nameOf({ kind, uid: String(uid) }));
    if (!id) throw new NotHere();
    return id;
  };
  const row = refs ? refs(content, toId) : content;
  check?.(row);
  const values = Object.fromEntries(
    Object.entries(getTableColumns(table))
      .filter(([key]) => (column ? key === column : key !== "id") && key in row)
      .map(([key, { dataType }]) => [key, dataType === "date" ? new Date(row[key]) : row[key]]),
  );
  const id = column ? toId("recordings", uid) : ids.get(nameOf({ kind, uid }));
  if (id) {
    await tx.update(table).set(values).where(eq(table.id, id));
    return Number(id);
  }
  const [made] = await tx.insert(table).values(values).returning({ id: table.id });
  return made.id as number;
}

/** Adds a thing like `item`, which the triggers give a uid of its own. */
export const addCopy = (tx: Tx, ids: Ids, { kind, content }: Item) =>
  put(tx, ids, kind, "", content ?? {});

/** Makes a thing here what `item` says. */
export async function write(tx: Tx, ids: Ids, item: Item, settled: number) {
  const { kind, uid, version, content } = item;
  const { table } = kinds[kind];
  let rowId: number | null = null;
  if (content) rowId = await put(tx, ids, kind, uid, content);
  else await tx.delete(table).where(eq(table.id, ids.get(nameOf(item)) ?? 0));

  // The triggers took that for a change made here.
  const same = or(eq(savedWork.uid, uid), rowId ? eq(savedWork.rowId, rowId) : undefined);
  await tx.delete(savedWork).where(and(eq(savedWork.kind, kind), same));
  await tx.insert(savedWork).values({ kind, uid, rowId, version, settled });
  ids.set(nameOf(item), rowId);
}

export function markSettled(tx: Tx, { kind, uid }: Pick<Item, "kind" | "uid">, version: number) {
  return tx
    .update(savedWork)
    .set({ settled: version })
    .where(and(eq(savedWork.kind, kind), eq(savedWork.uid, uid)));
}

/** Does `work` whole or not at all, and tells which: one bad item must not hold the others. */
export async function attempt(tx: Tx, work: (tx: Tx) => Promise<unknown>) {
  try {
    await tx.transaction(work);
    return true;
  } catch (error) {
    if (!(error instanceof NotHere)) console.error(`Saved work left out: ${messageOf(error)}`);
    return false;
  }
}
