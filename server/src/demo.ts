import { prepare } from "./db/test-database.ts";
import { env } from "./env.ts";
import { FakeMaster } from "./master/test-master.ts";

const car = Object.assign(new FakeMaster(), { lapSeconds: 12 });
await car.listen(Number(new URL(env.MASTER_URL ?? "").port));
await prepare(env.DATABASE_URL);
await import("./index.ts");

setInterval(() => car.park(20), 120_000);
process.on("SIGUSR2", () => car.silence("engine_node_5"));
