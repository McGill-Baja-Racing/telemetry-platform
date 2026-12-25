import { setTimeout as sleep } from "node:timers/promises";
import { expect, test, vi } from "vitest";
import { app } from "../app.ts";
import { liveRoutesOf } from "./routes.ts";
import { connectCar, filled, patience } from "./test-live.ts";

const LONG = 30_000;

test.concurrent(
  "two pages watch through one reader, which slows down after the last one",
  async (context) => {
    const { master, pages, until, open, countOf } = await connectCar(context, {
      logger: "running",
    });
    await until("recording");
    await vi.waitFor(() => expect(master.hasViewer).toBe(true), patience);
    const [fast, slow] = await Promise.all([open(20), open(5)]);
    await vi.waitFor(() => expect(filled(slow).length).toBeGreaterThan(5), patience);

    expect(master.leases).toBe(1);
    // Each page keeps its own rate. By how much depends on how busy this computer is.
    expect(filled(fast).length).toBeGreaterThan(filled(slow).length);
    const pairs = filled(slow).flatMap((row) => {
      const seen = fast.find(({ at }) => at === row.at);
      return seen ? [[row.values, seen.values]] : [];
    });
    expect(pairs.length).toBeGreaterThan(3);
    for (const [onSlow, onFast] of pairs) expect(onSlow).toMatchObject(onFast);
    // The car sends mg and km/h × 100.
    const { mpu_accel_x, gps_speed } = Object.assign({}, ...slow.map((row) => row.values));
    expect(Math.abs(mpu_accel_x)).toBeLessThan(1);
    expect(gps_speed).toBeLessThan(50);

    pages.abort();
    await sleep(500);
    const reads = countOf("GET /api/live/samples");
    await sleep(1000);
    expect(countOf("GET /api/live/samples") - reads).toBeGreaterThan(0);
    expect(countOf("GET /api/live/samples") - reads).toBeLessThan(8);
  },
  LONG,
);

test.concurrent(
  "live comes back by itself after the car was out of range",
  async (context) => {
    const { master, masterUrl, until, open } = await connectCar(context, { logger: "running" });
    await until("recording");
    const rows = await open(10);
    await vi.waitFor(() => expect(filled(rows).length).toBeGreaterThan(3), patience);

    await master.disconnect();
    await until("reconnecting");
    const before = filled(rows).length;
    expect(rows.length).toBeGreaterThan(before + 3);

    await master.listen(Number(new URL(masterUrl).port));
    await until("recording");
    await vi.waitFor(() => expect(filled(rows).length).toBeGreaterThan(before + 3), patience);
  },
  LONG,
);

test.concurrent(
  "says that a node went silent while it records, until it is back",
  async (context) => {
    const { master, read, until } = await connectCar(context, { logger: "running" });
    await until("recording");
    const problems = (list: string[]) =>
      vi.waitFor(async () => expect((await read()).problems).toEqual(list), patience);
    await problems([]);
    master.silence("engine_node_5");
    master.silence("aim_evo4s");
    const silent = ["engine_node_5", "aim_evo4s"];
    await problems(silent.map((node) => `critical: ${node}: not responding`));
    master.silent.clear();
    await problems([]);
  },
  LONG,
);

test.concurrent(
  "starts, stops and renames, and says what the car refuses",
  async (context) => {
    const { master, read, send, until } = await connectCar(context, { gpsWaitMs: 300 });
    await until("idle");
    expect((await send("POST", "/start", { name: "endurance loop" })).status).toBe(400);
    const started = send("POST", "/start");
    await until("starting");
    expect(await (await started).json()).toMatchObject({ state: "recording", recordingSeconds: 0 });

    const again = await send("POST", "/start");
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: expect.stringContaining("not valid") });

    const stopped = await (await send("POST", "/stop")).json();
    expect(stopped).toMatchObject({ state: "stopping", recordingSeconds: null });
    await until("idle");
    const { file } = (await read()).status;
    expect((await send("PATCH", `/logs/${file}`, { name: "endurance" })).status).toBe(200);
    await vi.waitFor(
      async () => expect((await read()).status.file).toBe("endurance.bin"),
      patience,
    );
    expect([...master.logs.keys()]).toEqual(["endurance.bin"]);
  },
  LONG,
);

test.concurrent(
  "says when the car does not answer a command",
  async (context) => {
    const { master, send, until } = await connectCar(context);
    await until("idle");
    await master.disconnect();
    const response = await send("POST", "/start");
    expect(response.status).toBe(504);
    expect(await response.json()).toEqual({ error: "The car did not answer" });
  },
  LONG,
);

test.concurrent(
  "says when another viewer holds the live data",
  async (context) => {
    const { until, read, open } = await connectCar(context, {
      logger: "running",
      hasOtherViewer: true,
    });
    await until("recording");
    await open(10);
    const problem = "Another live viewer is active";
    await vi.waitFor(async () => expect((await read()).liveProblem).toBe(problem), patience);
  },
  LONG,
);

test("another site open in the browser cannot stop the car", async () => {
  const stop = (origin: string) =>
    app.request("http://car.test/api/live/stop", { method: "POST", headers: { origin } });
  expect((await stop("http://elsewhere.test")).status).toBe(403);
  expect((await stop("http://car.test")).status).toBe(404);
});

test("a server without a car has no live", async () => {
  const online = liveRoutesOf(null);
  expect(await (await online.request("/")).json()).toBeNull();
  expect((await online.request("/stop", { method: "POST" })).status).toBe(404);
});
