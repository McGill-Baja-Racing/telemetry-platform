import { existsSync } from "node:fs";
import { z } from "zod";

if (existsSync(".env")) process.loadEnvFile();

const given = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value));

export const env = z
  .object({
    DATABASE_URL: z.string(),
    HOST: z.string().default("localhost"),
    PORT: z.coerce.number().default(3000),
    MASTER_URL: z.url().optional(),
    /** Without it, no one has to sign in. */
    APP_PASSWORD: z.string().min(16).optional(),
    /** Https only: the club's password goes there. */
    CLOUD_URL: z.url({ protocol: /^https$/ }).optional(),
    CLOUD_PASSWORD: z.string().default(""),
    BACKUP_DIR: z.string().optional(),
  })
  .parse(given);
