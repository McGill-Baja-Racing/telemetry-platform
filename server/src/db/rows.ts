import { eq, type InferInsertModel, type InferSelectModel } from "drizzle-orm";
import type { PgColumn, PgTable, PgUpdateSetSource } from "drizzle-orm/pg-core";
import { db } from "./index.ts";

type Table = PgTable & { id: PgColumn };

export async function insertRow<T extends Table>(table: T, row: InferInsertModel<T>) {
  const [saved] = await db.insert(table).values(row).returning();
  return saved as InferSelectModel<T>;
}

export async function updateRow<T extends Table>(table: T, id: number, set: PgUpdateSetSource<T>) {
  const [saved] = await db.update(table).set(set).where(eq(table.id, id)).returning();
  return saved as InferSelectModel<T> | undefined;
}

export async function deleteRow(table: Table, id: number) {
  const deleted = await db.delete(table).where(eq(table.id, id)).returning({ id: table.id });
  return deleted.length > 0;
}
