import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { app } from "./app.ts";
import { runExchange } from "./cloud/sync.ts";
import { runCollector, status } from "./collector/collector.ts";
import { env } from "./env.ts";
import { followCar } from "./live/routes.ts";

const MINUTE_MS = 60_000;

const onFound = (path: string, c: Context) =>
  c.header("Cache-Control", path.includes("/assets/") ? "max-age=31536000, immutable" : "no-cache");

const server = new Hono()
  .route("/", app)
  .use(serveStatic({ root: "../web/dist", onFound, precompressed: true }))
  .get("*", serveStatic({ path: "../web/dist/index.html", onFound, precompressed: true }));

serve(
  {
    fetch: server.fetch,
    hostname: env.HOST,
    port: env.PORT,
    serverOptions: {
      // Node's 5 minutes for a request to arrive are too few for a long log over a phone.
      requestTimeout: 60 * MINUTE_MS,
      // Longer than the 2 minutes of Caddy, or it can send a request on a connection being closed.
      keepAliveTimeout: 3 * MINUTE_MS,
    },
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
