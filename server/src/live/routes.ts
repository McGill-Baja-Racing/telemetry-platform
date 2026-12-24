import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { interruptDownload } from "../collector/collector.ts";
import { env } from "../env.ts";
import { calculatedFrom } from "../formulas/calculate.ts";
import { Master, MasterError } from "../master/client.ts";
import { addMark, writeMark } from "../notes/marks.ts";
import { written } from "../notes/routes.ts";
import { idParam, validated } from "../recordings/routes.ts";
import { Car } from "./car.ts";
import { Relay, readLiveFormulas } from "./relay.ts";

/** Something is always sent, or the server would not notice a phone that left without a word. */
const PING_MS = 15_000;

/** The names the master takes, given without their `.bin`. */
const logName = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,40}$/, "Use 1 to 40 letters, digits, _ or -")
  .transform((name) => `${name}.bin`);

const streamQuery = z.object({ rate: z.coerce.number().min(1).max(20) });

/** A moment is saved at once: what the note says can be typed after, or never. */
const markBody = written.extend({
  text: written.shape.text.default("Marked moment"),
  author: written.shape.author.default("Someone"),
});

/**
 * Saves the moment this is called at, before the clock may have to be read: what is said about it
 * comes after. `recordingSeconds` is for the car's screens, which last read it up to 2 s ago.
 */
async function markNow(car: Car, relay: Relay, words: z.infer<typeof markBody>) {
  const pressedAt = performance.now();
  if (car.needsClock) {
    // The master answers nothing else while it sends a log.
    interruptDownload();
    await relay.readClock();
  }
  const { id } = await addMark({ ...words, ...car.moment(pressedAt) });
  return { id, recordingSeconds: car.read().recordingSeconds };
}

export const relayOf = (masterUrl: string) => new Relay(new Car(new Master(masterUrl)));

/** What the car's screens and buttons use. The online server has no `relay`: no car, no live. */
export function carRoutes(relay: Relay | null) {
  const car = relay?.car;
  const carState = () =>
    car ? { ...car.read(), liveProblem: relay.problem, place: relay.place ?? null } : null;

  const withCar = createMiddleware<{ Variables: { car: Car; relay: Relay } }>(async (c, next) => {
    if (!car || !relay) return c.json({ error: "No car is connected to this server" }, 404);
    c.set("car", car);
    c.set("relay", relay);
    await next();
  });

  return new Hono()
    .get("/", (c) => c.json(carState()))
    .get("/signals", withCar, async (c) => {
      const sent = [...(await c.var.car.signals()).values()];
      const names = new Set(sent.map(({ name }) => name));
      return c.json([...sent, ...(await calculatedFrom(names, readLiveFormulas()))]);
    })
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
    .post("/marks", withCar, validated("json", markBody), async (c) =>
      c.json(await markNow(c.var.car, c.var.relay, c.req.valid("json")), 201),
    )
    .patch("/marks/:id", idParam, validated("json", written.partial({ text: true })), async (c) => {
      const mark = await writeMark(c.req.valid("param").id, c.req.valid("json"));
      return mark ? c.json(mark) : c.json({ error: "No such mark" }, 404);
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

const carRelay = env.MASTER_URL ? relayOf(env.MASTER_URL) : null;
export const liveRoutes = carRoutes(carRelay);
/** Reads the car as soon as it records, with no page open: most recordings start by themselves. */
export const followCar = () => carRelay?.follow();
