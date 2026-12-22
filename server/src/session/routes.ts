import { createHash, scryptSync, timingSafeEqual } from "node:crypto";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { env } from "../env.ts";
import { validated } from "../recordings/routes.ts";

const COOKIE = "session";
const SESSION_SECONDS = 90 * 24 * 60 * 60;
const WRONG_PER_MINUTE = 20;

const password = env.APP_PASSWORD;
/** Signs the cookies. It comes from the password, so changing the password signs everyone out. */
const key = password ? scryptSync(password, "bajaapp-session", 32) : null;

/** Wrong passwords in the last minute, by address. */
const wrong = new Map<string, number>();
setInterval(() => wrong.clear(), 60_000).unref();

/** Caddy sets this header itself and drops the one a client sends. */
const addressOf = (c: Context) => c.req.header("x-forwarded-for") ?? "";

function isPassword(text: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return password === undefined || timingSafeEqual(digest(text), digest(password));
}

/** Refuses a request without a valid session, when this server has a password. */
export const signedIn = createMiddleware(async (c, next) => {
  const expiresAt = key ? Number(await getSignedCookie(c, key, COOKIE)) : Number.POSITIVE_INFINITY;
  if (!(expiresAt > Date.now())) return c.json({ error: "Sign in first" }, 401);
  await next();
});

export const sessionRoutes = new Hono()
  .get("/", signedIn, (c) => c.json({ canSignOut: key !== null }))
  .post(
    "/",
    bodyLimit({ maxSize: 1024 }),
    validated("json", z.object({ password: z.string() })),
    async (c) => {
      const address = addressOf(c);
      const count = wrong.get(address) ?? 0;
      if (count >= WRONG_PER_MINUTE) {
        return c.json({ error: "Too many wrong passwords, try again in a minute" }, 429);
      }
      if (!isPassword(c.req.valid("json").password)) {
        wrong.set(address, count + 1);
        return c.json({ error: "Wrong password" }, 401);
      }
      if (key) {
        const expiresAt = String(Date.now() + SESSION_SECONDS * 1000);
        await setSignedCookie(c, COOKIE, expiresAt, key, {
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
          maxAge: SESSION_SECONDS,
        });
      }
      return c.body(null, 204);
    },
  )
  .delete("/", (c) => {
    deleteCookie(c, COOKIE, { secure: true });
    return c.body(null, 204);
  });
