import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { env } from "../env.ts";
import { Master, MasterError } from "../master/client.ts";
import { validated } from "../recordings/routes.ts";
import { Car } from "./car.ts";
import { Relay } from "./relay.ts";

/** Something is always sent, or the server would not notice a phone that left without a word. */
const PING_MS = 15_000;

/** The names the master takes, given without their `.bin`. */
const logName = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,40}$/, "Use 1 to 40 letters, digits, _ or -")
  .transform((name) => `${name}.bin`);

const streamQuery = z.object({ rate: z.coerce.number().min(1).max(20) });

/** What the car's screens and buttons use. The online server has no `masterUrl`: no car, no live. */
export function carRoutes(masterUrl: string | undefined) {
  const car = masterUrl ? new Car(new Master(masterUrl)) : null;
  const relay = car && new Relay(car);
  const carState = () => car && { ...car.read(), liveProblem: relay?.problem ?? null };

  const withCar = createMiddleware<{ Variables: { car: Car; relay: Relay } }>(async (c, next) => {
    if (!car || !relay) return c.json({ error: "No car is connected to this server" }, 404);
    c.set("car", car);
    c.set("relay", relay);
    await next();
  });

  return new Hono()
    .get("/", (c) => c.json(carState()))
    .get("/signals", withCar, async (c) => c.json([...(await c.var.car.signals()).values()]))
    .get("/stream", withCar, validated("query", streamQuery), (c) =>
      streamSSE(c, async (stream) => {
        const { rate } = c.req.valid("query");
        const send = (row: object) => stream.writeSSE({ event: "row", data: JSON.stringify(row) });
        stream.onAbort(c.var.relay.watch({ rate, send }));
        while (!stream.aborted) {
          await stream.writeSSE({ event: "ping", data: "" });
          await stream.sleep(PING_MS);
        }
      }),
    )
    .post(
      "/start",
      withCar,
      validated("json", z.object({ name: logName.optional() })),
      async (c) => {
        await c.var.car.start(c.req.valid("json").name);
        return c.json(carState());
      },
    )
    .post("/stop", withCar, async (c) => {
      await c.var.car.stop();
      return c.json(carState());
    })
    .patch("/logs/:name", withCar, validated("json", z.object({ name: logName })), async (c) => {
      await c.var.car.rename(c.req.param("name"), c.req.valid("json").name);
      return c.json(carState());
    })
    .onError(refused);
}

/** Why the car did not do what it was asked, in its own words when it answered. */
function refused(error: Error, c: Context) {
  if (error instanceof MasterError) return c.json({ error: error.message }, 409);
  const isSilent = error.name === "TimeoutError" || error.message === "fetch failed";
  if (!isSilent) throw error;
  return c.json({ error: "The car did not answer" }, 504);
}

export const liveRoutes = carRoutes(env.MASTER_URL);
