export type Cloud = {
  url: string;
  password: string;
  isCarBusy: () => boolean;
};

/** Something is wrong with what was exchanged, not with the connection: the rest can go on. */
export class Refused extends Error {}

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

const TIMEOUT_MS = 60_000;

export async function request(cloud: Cloud, path: string, init: RequestInit) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const response = await fetch(new URL(path, cloud.url), { signal, ...init });
  if (response.ok || response.status === 304) return response;
  throw new Refused(`${cloud.url} answered ${response.status}: ${await response.text()}`);
}

const seen = new Map<string, { etag: string; content: unknown }>();

export async function readUnlessSame<T>(cloud: Cloud, cookie: string, path: string) {
  const last = seen.get(path);
  const headers = { cookie, "if-none-match": last?.etag ?? "" };
  const response = await request(cloud, path, { headers });
  if (last && response.status === 304) return last.content as T;
  const content = (await response.json()) as T;
  seen.set(path, { etag: response.headers.get("etag") ?? "", content });
  return content;
}
