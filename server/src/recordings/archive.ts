import { sql } from "../db/index.ts";

export async function readArchived() {
  const rows = await sql<{ id: number }[]>`
    select recordings.id from recordings join archived_runs using (sha256) where archived
  `;
  return new Set(rows.map(({ id }) => id));
}

export async function saveArchived(ids: number[], archived: boolean) {
  const { count } = await sql`
    insert into archived_runs (sha256, archived)
    select sha256, ${archived} from recordings where id in ${sql(ids)}
    on conflict (sha256) do update set archived = excluded.archived
  `;
  return count;
}
