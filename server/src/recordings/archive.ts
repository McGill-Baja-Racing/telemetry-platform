/**
 * Runs the team put away, such as the seconds the car records when it is only switched on. A run
 * is archived, never deleted: every list says which runs are, and the web leaves them out in one
 * place, `isShown` of `useCars.ts`. Their page, notes and export stay.
 */
import { sql } from "../db/index.ts";

/** The ids of the archived runs. */
export async function readArchived() {
  const rows = await sql<{ id: number }[]>`
    select recordings.id from recordings join archived_runs using (sha256) where archived
  `;
  return new Set(rows.map(({ id }) => id));
}

/** Archives runs, or brings them back, and gives how many of `ids` there are. */
export async function saveArchived(ids: number[], archived: boolean) {
  const { count } = await sql`
    insert into archived_runs (sha256, archived)
    select sha256, ${archived} from recordings where id in ${sql(ids)}
    on conflict (sha256) do update set archived = excluded.archived
  `;
  return count;
}
