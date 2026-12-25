/**
 * Logs on their way from one computer to another. What has arrived of one stays for a day, so that
 * after a cut only the rest is sent, and a sender that missed the answer sends nothing again.
 */
import { constants } from "node:fs";
import { mkdir, open, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HTTPException } from "hono/http-exception";

const FOLDER = join(tmpdir(), "baja-transit");
const HOUR_MS = 60 * 60 * 1000;

let sweptAt = 0;

/** Deletes what nobody asked for since yesterday, once an hour at most. */
async function sweep() {
  if (Date.now() - sweptAt < HOUR_MS) return;
  sweptAt = Date.now();
  for (const file of await readdir(FOLDER)) {
    const path = join(FOLDER, file);
    const left = await stat(path).catch(() => null);
    if (left && Date.now() - left.mtimeMs > 24 * HOUR_MS) await rm(path, { force: true });
  }
}

/** The file called `name` among the logs in transit, which goes a day after its last change. */
export async function transitFile(name: string) {
  await mkdir(FOLDER, { recursive: true });
  await sweep();
  return join(FOLDER, name);
}

/** How many bytes of the log called `key` have arrived. */
export async function received(key: string) {
  const file = await stat(await transitFile(key)).catch(() => null);
  return file?.size ?? 0;
}

/**
 * Writes the bytes `from` and on of the log called `key`, and gives its path once they end, so once
 * it is whole. Throws when the connection is lost, or on a gap after what has arrived.
 */
export async function receive(
  key: string,
  from: number,
  body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
) {
  if (from > (await received(key))) throw new HTTPException(409, { message: "Send it again" });
  const path = await transitFile(key);
  // Never emptied: a lost connection may still be writing, the same bytes at the same places.
  const file = await open(path, constants.O_WRONLY | constants.O_CREAT);
  let end = from;
  try {
    for await (const chunk of body) {
      const { bytesWritten } = await file.write(chunk, 0, chunk.length, end);
      if (bytesWritten < chunk.length) throw new Error("The disk is full");
      end += bytesWritten;
    }
  } finally {
    await file.close();
  }
  return path;
}
