import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? "postgres://baja:baja@localhost:5432/telemetry_test",
      // A test must not send its runs online, nor need the password, whatever .env says.
      CLOUD_URL: "",
      APP_PASSWORD: "",
    },
    globalSetup: "./src/db/test-database.ts",
  },
});
