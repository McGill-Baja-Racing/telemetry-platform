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
import { idParam, logName, validated } from "../requests.ts";
import { Car } from "./car.ts";
import { Relay, readLiveFormulas } from "./relay.ts";

/** Without something sent, the server would not notice a phone gone without a word. */
const PING_MS = 15_000;

const typedName = z
  .string()
  .transform((name) => `${name}.bin`)
  .pipe(logName);

const streamQuery = z.object({ rate: z.coerce.number().min(1).max(20) });

const markBody = written.extend({
  text: written.shape.text.default("Marked moment"),
  author: written.shape.author.default("Someone"),
});

async function markNow(car: Car, relay: Relay, words: z.infer<typeof markBody>) {
  const pressedAt = performance.now();
  if (car.needsClock) {
    interruptDownload();
    await relay.readClock();
  }
  const { id } = await addMark({ ...words, ...car.moment(pressedAt) });
  return { id, recordingSeconds: car.read().recordingSeconds };
}

export const relayOf = (masterUrl: string) => new Relay(new Car(new Master(masterUrl)));

/** `relay` is null on the online server, which has no car. */
export function liveRoutesOf(relay: Relay | null) {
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
      validated("json", z.object({ name: typedName.optional() })),
      async (c) => {
        await c.var.car.start(c.req.valid("json").name);
        return c.json(carState());
      },
    )
    .post("/stop", withCar, async (c) => {
      await c.var.car.stop();
      return c.json(carState());
    })
    .patch("/logs/:name", withCar, validated("json", z.object({ name: typedName })), async (c) => {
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

function refused(error: Error, c: Context) {
  if (error instanceof MasterError) {
    return c.json({ error: error.message }, error.status === 504 ? 504 : 409);
  }
  const isSilent = error.name === "TimeoutError" || error.message === "fetch failed";
  if (!isSilent) throw error;
  return c.json({ error: "The car did not answer" }, 504);
}

const carRelay = env.MASTER_URL ? relayOf(env.MASTER_URL) : null;
export const liveRoutes = liveRoutesOf(carRelay);
/** Most recordings start by themselves: follows the car with no page open. */
export const followCar = () => carRelay?.follow();
