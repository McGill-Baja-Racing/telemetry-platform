import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pairLog, useLogImport } from "./logImport.ts";

vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries() {} }) }));

const files = (...names: string[]) => names.map((name) => ({ name }));

test("pairs a log with its .utc companion, named as on the card or without .bin", () => {
  expect(pairLog(files("log_0001.bin.utc", "log_0001.bin"))).toEqual({
    bin: { name: "log_0001.bin" },
    utc: { name: "log_0001.bin.utc" },
  });
  expect(pairLog(files("log_0001.bin", "log_0001.utc"))).toMatchObject({
    utc: { name: "log_0001.utc" },
  });
  expect(pairLog(files("log_0001.bin"))).toEqual({ bin: { name: "log_0001.bin" }, utc: undefined });
});

test("refuses anything else", () => {
  expect(pairLog(files("log_0001.bin", "log_0002.bin.utc"))).toBe(
    "log_0002.bin.utc is not the .utc file of log_0001.bin.",
  );
  for (const picked of [
    files("a.bin", "b.bin"),
    files("a.csv"),
    files("a.bin", "a.csv"),
    files(),
  ]) {
    expect(pairLog(picked)).toBe("Pick one .bin log, and its .utc file if it has one");
  }
});

/** What the browser sends, for the test to answer or to cut. */
class FakeRequest {
  static sent: FakeRequest[] = [];
  upload: { onprogress?: (event: { loaded: number }) => void; onload?: () => void } = {};
  status = 0;
  response: unknown = null;
  query = new URLSearchParams();
  size = 0;
  onload = () => {};
  onerror = () => {};
  abort() {}
  open(_: string, url: string) {
    this.query = new URL(url, "http://localhost").searchParams;
  }
  send(body: Blob) {
    this.size = body.size;
    FakeRequest.sent.push(this);
  }
  answer(status: number, response: unknown) {
    Object.assign(this, { status, response }).onload();
  }
}

/** What the server says it has of the log, or null while it cannot be reached. */
let received: number | null;

beforeEach(() => {
  vi.useFakeTimers();
  FakeRequest.sent = [];
  received = null;
  vi.stubGlobal("XMLHttpRequest", FakeRequest);
  vi.stubGlobal("fetch", async () => {
    if (received === null) throw new TypeError("Failed to fetch");
    return Response.json({ received });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const log = () => [new File([new Uint8Array(100)], "log_0001.bin")];

test("sends the rest of a log once the server answers again", async () => {
  const imported = vi.fn();
  const { state, start } = useLogImport(imported);
  start(log());
  const [first] = FakeRequest.sent;
  first.upload.onprogress?.({ loaded: 60 });
  expect(state.value).toMatchObject({ step: "uploading", progress: 0.6 });

  first.onerror();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(state.value).toMatchObject({ step: "waiting", progress: 0.6 });
  expect(FakeRequest.sent).toHaveLength(1);

  received = 40;
  await vi.advanceTimersByTimeAsync(3000);
  const rest = FakeRequest.sent[1];
  expect(rest.query.get("key")).toBe(first.query.get("key"));
  expect([rest.query.get("from"), rest.size]).toEqual(["40", 60]);
  expect(state.value).toMatchObject({ step: "uploading", progress: 0.4 });

  // Nothing moves for 15 s, though the browser says nothing of it.
  await vi.advanceTimersByTimeAsync(15_000);
  expect(state.value).toMatchObject({ step: "waiting" });
  received = 100;
  await vi.advanceTimersByTimeAsync(3000);
  expect(state.value).toMatchObject({ step: "importing" });
  FakeRequest.sent[2].answer(200, { id: 7, isNew: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(state.value).toEqual({ step: "done", name: "log_0001.bin", id: 7, isNew: true });
  expect(imported).toHaveBeenCalledWith(7);
});

test("sends nothing more once cancelled or refused", async () => {
  const { state, start, cancel } = useLogImport(() => {});
  start(log());
  FakeRequest.sent[0].onerror();
  await vi.advanceTimersByTimeAsync(0);
  cancel();
  received = 40;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(state.value).toBeNull();
  expect(FakeRequest.sent).toHaveLength(1);

  start(log());
  FakeRequest.sent[1].answer(400, { error: "log_0001.bin has no samples" });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(state.value).toMatchObject({ step: "failed", error: "log_0001.bin has no samples" });
  expect(FakeRequest.sent).toHaveLength(2);
});
