export type Cloud = {
  url: string;
  password: string;
  /** While the car sends its logs, nothing starts being sent online. */
  isCarBusy: () => boolean;
};

/** Something is wrong with what was exchanged, not with the connection: the rest can go on. */
export class Refused extends Error {}

/** Signs in to the online server. Send the result as the `cookie` header of what follows. */
export async function signIn(cloud: Cloud) {
  const response = await request(cloud, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: cloud.password }),
  });
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

/**
 * Asks the online server for `path`. Throws `Refused`, with what it said, on any answer but a
 * success or 304.
 */
export async function request(cloud: Cloud, path: string, init: RequestInit) {
  const response = await fetch(new URL(path, cloud.url), init);
  if (response.ok || response.status === 304) return response;
  throw new Refused(`${cloud.url} answered ${response.status}: ${await response.text()}`);
}

const seen = new Map<string, { etag: string; content: unknown }>();

/** The JSON at `path`, which the online server does not send again while nothing in it changes. */
export async function readUnlessSame<T>(cloud: Cloud, cookie: string, path: string) {
  const last = seen.get(path);
  const headers = { cookie, "if-none-match": last?.etag ?? "" };
  const response = await request(cloud, path, { headers });
  if (last && response.status === 304) return last.content as T;
  const content = (await response.json()) as T;
  seen.set(path, { etag: response.headers.get("etag") ?? "", content });
  return content;
}
