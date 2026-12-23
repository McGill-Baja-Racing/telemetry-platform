import { existsSync } from "node:fs";
import { z } from "zod";

if (existsSync(".env")) process.loadEnvFile();

/** `KEY=` counts as not set. */
const given = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value));

export const env = z
  .object({
    DATABASE_URL: z.string(),
    PORT: z.coerce.number().default(3000),
    MASTER_URL: z.url().optional(),
    /** Without it nobody signs in, as on the laptop at the track. */
    APP_PASSWORD: z.string().min(16).optional(),
    CLOUD_URL: z.url().optional(),
    CLOUD_PASSWORD: z.string().default(""),
    /** Where the daily backups go. Without it, as in development, nothing is said about them. */
    BACKUP_DIR: z.string().optional(),
  })
  .parse(given);
