export type Cloud = {
  url: string;
  password: string;
  /** While the car sends its logs, nothing starts being sent online. */
  isCarBusy: () => boolean;
};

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

/** Asks the online server for `path`. Throws, with what it said, on any answer but a success or 304. */
export async function request(cloud: Cloud, path: string, init: RequestInit) {
  const response = await fetch(new URL(path, cloud.url), init);
  if (response.ok || response.status === 304) return response;
  throw new Error(`${cloud.url} answered ${response.status}: ${await response.text()}`);
}
