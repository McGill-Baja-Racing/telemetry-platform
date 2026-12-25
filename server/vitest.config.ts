import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? "postgres://baja:baja@localhost:5432/telemetry_test",
      // Whatever .env says, a test must not reach the car or the online server, nor need the password.
      MASTER_URL: "",
      CLOUD_URL: "",
      APP_PASSWORD: "",
    },
    globalSetup: "./src/db/test-database.ts",
  },
});
