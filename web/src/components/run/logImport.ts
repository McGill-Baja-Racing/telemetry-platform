import { useQueryClient } from "@tanstack/vue-query";
import { type InferResponseType, parseResponse } from "hono/client";
import { ref } from "vue";
import { client } from "../../api.ts";

export type LogImport =
  | { step: "uploading"; name: string; progress: number }
  /** The connection is lost: the rest goes once the server answers again. */
  | { step: "waiting"; name: string; progress: number }
  | { step: "importing"; name: string }
  | { step: "done"; name: string; id: number; isNew: boolean }
  | { step: "failed"; name: string; error: string };

type Imported = InferResponseType<typeof client.api.uploads.$post, 200>;

/**
 * The `.bin` log among the picked files, and its `.utc` companion if picked too. On the card,
 * the companion of `log_0001.bin` is `log_0001.bin.utc`.
 */
export function pairLog<File extends { name: string }>(files: File[]) {
  const bins = files.filter((file) => /\.bin$/i.test(file.name));
  const utcs = files.filter((file) => /\.utc$/i.test(file.name));
  if (bins.length !== 1 || utcs.length > 1 || files.length !== bins.length + utcs.length) {
    return "Pick one .bin log, and its .utc file if it has one";
  }
  const [bin, utc] = [bins[0], utcs[0]];
  const companions = [`${bin.name}.utc`, bin.name.replace(/\.bin$/i, ".utc")];
  if (utc && !companions.includes(utc.name))
    return `${utc.name} is not the .utc file of ${bin.name}.`;
  return { bin, utc };
}

const RETRY_MS = 3_000;
/** Without progress for this long, the connection is lost, whatever the browser says. */
const STALLED_MS = 15_000;
/** The answers of a server that restarts, or that no longer has what arrived before a cut. */
const PASSING = [409, 502, 503, 504];

/** Names an upload, so that the server finds what arrived of it after a cut. */
function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Posts `body` and tells how many bytes of it are sent. Rejects when the connection is lost.
 * XMLHttpRequest, as `fetch` cannot tell how much was sent.
 */
function post(url: string, body: Blob, onSent: (bytes: number) => void, signal: AbortSignal) {
  return new Promise<XMLHttpRequest>((resolve, reject) => {
    const request = new XMLHttpRequest();
    let stalled: ReturnType<typeof setTimeout>;
    const lose = () => {
      clearTimeout(stalled);
      request.abort();
      reject(new Error("The connection is lost"));
    };
    const show = (bytes: number) => {
      clearTimeout(stalled);
      if (bytes < body.size) stalled = setTimeout(lose, STALLED_MS);
      onSent(bytes);
    };
    signal.addEventListener("abort", lose);
    request.responseType = "json";
    request.upload.onprogress = (event) => show(event.loaded);
    request.upload.onload = () => show(body.size);
    request.onload = () => resolve(request);
    request.onerror = lose;
    request.open("POST", url);
    request.send(body);
    show(0);
  });
}

/** Waits until the server answers again, and gives how many bytes of the log called `key` it has. */
async function receivedOf(key: string, signal: AbortSignal) {
  while (!signal.aborted) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    const answer = client.api.uploads[":key"].$get({ param: { key } });
    const upload = await parseResponse(answer).catch(() => null);
    if (upload) return upload.received;
  }
  return 0;
}

/**
 * Uploads a log with its progress, then waits while the server imports it. After a lost connection,
 * it sends the rest as soon as the server answers again.
 */
export function useLogImport(onImported: (id: number) => void) {
  const state = ref<LogImport | null>(null);
  const queryClient = useQueryClient();
  let upload = new AbortController();

  async function start(files: File[]) {
    const pair = pairLog(files);
    if (typeof pair === "string") {
      state.value = { step: "failed", name: "", error: pair };
      return;
    }
    upload = new AbortController();
    const { signal } = upload;
    const { name } = pair.bin;
    const log = new Blob(pair.utc ? [pair.utc, pair.bin] : [pair.bin]);
    const query = { name, utcBytes: String(pair.utc?.size ?? 0), key: newKey() };
    let from = 0;
    let progress = 0;
    const show = (bytes: number) => {
      progress = (from + bytes) / log.size;
      state.value =
        progress < 1 ? { step: "uploading", name, progress } : { step: "importing", name };
    };
    while (!signal.aborted) {
      const url = client.api.uploads.$path({ query: { ...query, from: String(from) } });
      const answer = await post(url, log.slice(from), show, signal).catch(() => null);
      if (signal.aborted) return;
      if (answer && !PASSING.includes(answer.status)) return finish(name, answer);
      state.value = { step: "waiting", name, progress };
      from = await receivedOf(query.key, signal);
    }
  }

  function finish(name: string, { status, response }: XMLHttpRequest) {
    if (status !== 200) {
      const error = response?.error ?? `The server answered ${status}`;
      state.value = { step: "failed", name, error };
      return;
    }
    const { id, isNew }: Imported = response;
    state.value = { step: "done", name, id, isNew };
    queryClient.invalidateQueries({ queryKey: ["recordings"] });
    onImported(id);
  }

  function cancel() {
    upload.abort();
    state.value = null;
  }

  return { state, start, cancel, dismiss: () => (state.value = null) };
}
