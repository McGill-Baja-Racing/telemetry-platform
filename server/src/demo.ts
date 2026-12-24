/**
 * The app with a fake car, to try a change without the team's runs nor the real car: `pnpm demo`,
 * then http://localhost:6184. A recording started there is imported a few seconds after its stop.
 * Its database, `demo_test`, stays from one time to the next.
 */
import { prepare } from "./db/test-database.ts";
import { env } from "./env.ts";
import { FakeMaster } from "./master/test-master.ts";

const car = Object.assign(new FakeMaster(), { lapSeconds: 12 });
await car.listen(Number(new URL(env.MASTER_URL ?? "").port));
await prepare(env.DATABASE_URL);
await import("./index.ts");

/** It stops on its circuit now and then, as a car that broke down would. */
setInterval(() => car.park(20), 120_000);
/** `kill -USR2 <pid>` cuts the engine's board off, to see what the app says of it. */
process.on("SIGUSR2", () => car.silence("engine_node_5"));
