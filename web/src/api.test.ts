import { DetailedError } from "hono/client";
import { expect, test } from "vitest";
import { errorText, isRefused } from "./api.ts";

const answer = (statusCode: number, error: string) =>
  new DetailedError("HTTP error", { statusCode, detail: { data: { error } } });

test("asks again only when the server did not refuse", () => {
  expect(isRefused(answer(404, "No such run"))).toBe(true);
  expect(isRefused(answer(502, "Bad gateway"))).toBe(false);
  expect(isRefused(new TypeError("Failed to fetch"))).toBe(false);
});

test("says in plain words that the server is out of reach", async () => {
  const { reason } = AbortSignal.abort(new DOMException("signal timed out", "TimeoutError"));
  expect(errorText(reason)).toBe("The server cannot be reached");
  expect(errorText(new TypeError("Load failed"))).toBe("The server cannot be reached");
  expect(errorText(answer(409, "The car is busy"))).toBe("The car is busy");
});
