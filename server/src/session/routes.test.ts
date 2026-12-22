import { afterAll, expect, test, vi } from "vitest";
import { app } from "../app.ts";
import { sql } from "../db/index.ts";

const { password } = vi.hoisted(() => {
  const password = "a password for the tests";
  process.env.APP_PASSWORD = password;
  return { password };
});

afterAll(() => sql.end());

const signIn = (text: string, address = "192.0.2.1") =>
  app.request("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": address },
    body: JSON.stringify({ password: text }),
  });

const cookieOf = (response: Response) => response.headers.getSetCookie()[0].split(";")[0];

test("refuses every route without a session", async () => {
  const routes = new Set(app.routes.map(({ method, path }) => `${method} ${path}`));
  const open = ["GET /api/health", "POST /api/session", "DELETE /api/session"];
  for (const route of routes) {
    const [method, path] = route.split(" ");
    if (method === "ALL" || open.includes(route)) continue;
    const response = await app.request(path.replace(":id", "1"), { method });
    expect(response.status, route).toBe(401);
  }
  expect((await app.request("/api/health")).status).toBe(200);
});

test("opens with the password, and closes on sign-out", async () => {
  const response = await signIn(password);
  expect(response.status).toBe(204);
  expect(response.headers.get("set-cookie")).toMatch(/HttpOnly; Secure; SameSite=Lax/);

  const headers = { cookie: cookieOf(response) };
  expect((await app.request("/api/recordings", { headers })).status).toBe(200);
  const session = await app.request("/api/session", { headers });
  expect(await session.json()).toEqual({ canSignOut: true });

  const left = await app.request("/api/session", { method: "DELETE", headers });
  expect(left.headers.get("set-cookie")).toMatch(/^session=; Max-Age=0/);
});

test("refuses a cookie that was changed or has expired", async () => {
  const cookie = cookieOf(await signIn(password));
  const later = cookie.replace(/=\d+/, `=${Date.now() * 2}`);
  expect((await app.request("/api/recordings", { headers: { cookie: later } })).status).toBe(401);

  vi.useFakeTimers({ now: Date.now() + 91 * 24 * 3600 * 1000, toFake: ["Date"] });
  expect((await app.request("/api/recordings", { headers: { cookie } })).status).toBe(401);
  vi.useRealTimers();
});

test("stops an address that keeps guessing, and no other", async () => {
  const guesser = "192.0.2.2";
  for (let i = 0; i < 20; i++) expect((await signIn("a guess", guesser)).status).toBe(401);
  expect((await signIn(password, guesser)).status).toBe(429);
  expect((await signIn(password)).status).toBe(204);
});
