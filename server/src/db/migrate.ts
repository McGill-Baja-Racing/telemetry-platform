import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

export async function applyMigrations(url: string) {
  const client = postgres(url, { onnotice: () => {} });
  const migrationsFolder = fileURLToPath(new URL("migrations", import.meta.url));
  await migrate(drizzle({ client }), { migrationsFolder });
  await client.end();
}

if (import.meta.main) {
  const { env } = await import("../env.ts");
  await applyMigrations(env.DATABASE_URL);
}
