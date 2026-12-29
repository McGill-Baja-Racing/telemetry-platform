const IDLE_TIMEOUT_MS = 15_000;

export function idleWatch() {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const stop = () => clearTimeout(timer);
  const expect = () => {
    stop();
    const silent = new Error(`no data for ${IDLE_TIMEOUT_MS / 1000} s`);
    timer = setTimeout(() => controller.abort(silent), IDLE_TIMEOUT_MS);
  };
  async function* watch(chunks: AsyncIterable<Uint8Array>) {
    expect();
    try {
      for await (const chunk of chunks) {
        expect();
        yield chunk;
      }
    } finally {
      stop();
    }
  }
  return { signal: controller.signal, expect, stop, watch };
}
