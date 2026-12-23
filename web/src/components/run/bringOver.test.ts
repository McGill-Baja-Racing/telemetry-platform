import { expect, test, vi } from "vitest";
import { bringOver } from "./bringOver.ts";

function browser(entries: Record<string, string>) {
  const kept = new Map(Object.entries(entries));
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    removeItem: (key: string) => void kept.delete(key),
  };
}

const line = [{ lat: 45.524, lon: -73.422 }];
const before = () =>
  browser({
    "track-lines": JSON.stringify([line]),
    "skipped-laps": JSON.stringify({ 600: [40.5] }),
  });

test("sends the lines and skipped laps once, then forgets them", async () => {
  const storage = before();
  const send = vi.fn(async () => {});
  await bringOver(storage, send);
  await bringOver(storage, send);
  expect(send.mock.calls).toEqual([[{ tracks: [line], skipped: [{ run: 600, at: [40.5] }] }]]);
  expect(storage.kept.size).toBe(0);
});

test("keeps them while the server does not take them", async () => {
  const storage = before();
  const refuse = () => Promise.reject(new Error("no table"));
  await expect(bringOver(storage, refuse)).rejects.toThrow("no table");
  expect(storage.kept.size).toBe(2);
});

test("asks nothing of the server for a browser that kept nothing", async () => {
  const send = vi.fn(async () => {});
  await bringOver(browser({ "track-lines": "[]", "skipped-laps": "{}" }), send);
  await bringOver(browser({}), send);
  expect(send).not.toHaveBeenCalled();
});
