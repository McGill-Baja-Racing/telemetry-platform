import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { expect, type TestContext, vi } from "vitest";
import { FakeMaster } from "../master/test-master.ts";
import type { LiveRow } from "./relay.ts";
import { carRoutes, relayOf } from "./routes.ts";

/** Longer than the 6 s of silence that make a car lost. */
export const patience = { timeout: 12_000, interval: 50 };

/** Rows with values: the empty ones only keep the time going. */
export const filled = (rows: LiveRow[]) => rows.filter((row) => Object.keys(row.values).length > 0);

/** A fake car and a server that reads it, over real connections, until the end of the test. */
export async function connectCar({ onTestFinished }: TestContext, setUp: Partial<FakeMaster> = {}) {
  const master = Object.assign(new FakeMaster(), setUp);
  const masterUrl = await master.listen();
  const relay = relayOf(masterUrl);
  const leave = relay.follow();
  const server = serve({ port: 0, fetch: carRoutes(relay).fetch });
  if (!server.listening) await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const pages = new AbortController();
  onTestFinished(async () => {
    pages.abort();
    leave();
    server.close();
    await master.disconnect();
  });

  // biome-ignore lint/suspicious/noExplicitAny: each test names the parts it checks.
  const read = async (path = ""): Promise<any> => (await fetch(url + path)).json();
  const send = (method: string, path: string, body: object = {}) =>
    fetch(url + path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const until = (state: string) =>
    vi.waitFor(async () => expect(await read()).toMatchObject({ state }), patience);
  const countOf = (route: string) => master.requests.filter((asked) => asked === route).length;

  /** Opens a page on the live stream: its rows add up in the array returned. */
  async function open(rate: number) {
    const rows: LiveRow[] = [];
    const { body } = await fetch(`${url}/stream?rate=${rate}`, { signal: pages.signal });
    void collectRows(body, rows).catch(() => {});
    return rows;
  }

  return { master, masterUrl, pages, read, send, until, countOf, open };
}

async function collectRows(body: ReadableStream<Uint8Array> | null, rows: LiveRow[]) {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of body ?? []) {
    const events = (rest + decoder.decode(chunk, { stream: true })).split("\n\n");
    rest = events.pop() ?? "";
    for (const event of events) {
      if (event.startsWith("event: row")) rows.push(JSON.parse(event.split("data: ")[1]));
    }
  }
}
