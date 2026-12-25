import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { compress } from "hono/compress";
import { app } from "./app.ts";
import { runExchange } from "./cloud/sync.ts";
import { runCollector, status } from "./collector/collector.ts";
import { env } from "./env.ts";
import { followCar } from "./live/routes.ts";

const HOUR_MS = 60 * 60 * 1000;

/** A build gives its assets new names, so only index.html has to be asked for again. */
const onFound = (path: string, c: Context) =>
  c.header("Cache-Control", path.includes("/assets/") ? "max-age=31536000, immutable" : "no-cache");

const server = new Hono()
  .route("/", app)
  .use(compress())
  .use(serveStatic({ root: "../web/dist", onFound }))
  .get("*", serveStatic({ path: "../web/dist/index.html", onFound }));

serve(
  {
    fetch: server.fetch,
    hostname: env.HOST,
    port: env.PORT,
    // Node gives a request 5 minutes to arrive, too short for a long log on a phone's connection.
    serverOptions: { requestTimeout: HOUR_MS },
  },
  (info) => console.log(`Server on http://localhost:${info.port}`),
);

if (env.MASTER_URL) runCollector(env.MASTER_URL);
followCar();
if (env.CLOUD_URL) {
  runExchange({
    url: env.CLOUD_URL,
    password: env.CLOUD_PASSWORD,
    isCarBusy: () => status.current !== null,
  });
}
