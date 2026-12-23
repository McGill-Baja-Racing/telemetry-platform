import { parseResponse } from "hono/client";
import { ref } from "vue";
import { client } from "../api.ts";

/** Whether this server has a password: the laptop at the track has none. */
export const canSignOut = ref(false);

export async function loadSession() {
  const response = await client.api.session.$get().catch(() => null);
  if (response?.ok) canSignOut.value = (await response.json()).canSignOut;
}

/** Signing in or out reloads the page, so that nothing read before stays on a shared computer. */
export async function signIn(password: string) {
  await parseResponse(client.api.session.$post({ json: { password } }));
  location.reload();
}

/** Signs out, then reloads the page, which asks for the password. */
export async function signOut() {
  await parseResponse(client.api.session.$delete());
  location.reload();
}
