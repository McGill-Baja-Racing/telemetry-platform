import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { type HttpBindings, serve } from "@hono/node-server";
import { testClient } from "hono/testing";
import { vi } from "vitest";
import type { AppType } from "../app.ts";
import { prepare } from "../db/test-database.ts";
import type { Cloud } from "./online.ts";

/** The app with a database of its own, as if on another computer. */
async function startServer(name: string) {
  const url = process.env.DATABASE_URL?.replace(/_test$/, `_${name}_test`) ?? "";
  await prepare(url);
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", url);
  vi.stubEnv("CLOUD_URL", "http://cloud.test");
  const { app } = await import("../app.ts");
  const { sql } = await import("../db/index.ts");
  const { exchangeSavedWork, waitingChanges } = await import("./exchange.ts");
  const { exchangeRuns } = await import("./runs.ts");
  const { importRecording } = await import("../recordings/import.ts");
  vi.unstubAllEnvs();
  const api = testClient<AppType>(app).api;
  return { app, sql, api, exchangeSavedWork, waitingChanges, exchangeRuns, importRecording };
}

export type Server = Awaited<ReturnType<typeof startServer>>;

/**
 * What becomes of a request that the laptop makes. `answer` does the online server's work, for that
 * request or the one given.
 */
type Connection = (
  answer: (instead?: Request) => Promise<Response>,
  bindings: HttpBindings,
  request: Request,
) => Promise<Response>;

/**
 * A laptop and an online server, each with its own database, named after `prefix` so that two test
 * files can run at once. Set `connection.current` to cut or watch what passes between them.
 */
export async function startServers(prefix = "") {
  const laptop = await startServer(`${prefix}laptop`);
  const online = await startServer(`${prefix}online`);
  const direct: Connection = (answer) => answer();
  const connection = { current: direct, restore: () => (connection.current = direct) };
  const web = serve({
    port: 0,
    fetch: (request, env) =>
      connection.current(
        async (instead = request) => online.app.fetch(instead),
        env as HttpBindings,
        request,
      ),
  });
  if (!web.listening) await once(web, "listening");
  const { port } = web.address() as AddressInfo;
  const cloud: Cloud = { url: `http://localhost:${port}`, password: "", isCarBusy: () => false };
  const close = async () => {
    web.close();
    await Promise.all([laptop.sql.end(), online.sql.end()]);
  };
  return { laptop, online, cloud, connection, close };
}
