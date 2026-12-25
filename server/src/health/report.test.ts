import { expect, test } from "vitest";
import {
  CURRENT_STATUS,
  decodeDiagnostics,
  decodeEvent,
  decodeStatus,
  offlineNodes,
  subjectCanId,
} from "./decode.ts";
import { buildReport, type Frame } from "./report.ts";
import { FRAMES } from "./test-frames.ts";

const RUN = { startMs: 0, endMs: 100_000 };
const SIGNALS = new Map([
  [178, "rear_brake_pressure"],
  [1793, "gps_latitude"],
]);

test("decodes a status", () => {
  expect(decodeStatus(FRAMES.statusOk)).toEqual({
    faults: 0,
    health: 0,
    sensors: [0, 0, 0, 0, 0, 0],
  });
  // CAN bus error and SD write, error, first sensor failed to start, second without readings.
  expect(decodeStatus(FRAMES.statusBad)).toEqual({
    faults: (1 << 7) | (1 << 10),
    health: 2,
    sensors: [3, 2, 0, 0, 0, 0],
  });
  expect(FRAMES.statusBad & CURRENT_STATUS).toBeTruthy();
});

test("decodes each kind of event, whatever the sign of its int32", () => {
  // Stored as -73215: its count of 511 sets the top bit.
  expect(decodeEvent(-73215 >>> 0)).toEqual({
    code: "samples_dropped",
    error: 0,
    subject: 0x71,
    count: 511,
  });
  expect(subjectCanId(0x71)).toBe(0x701);
  expect(decodeEvent(FRAMES.sensorRead)).toEqual({
    code: "sensor_read",
    error: 6,
    subject: 0xb2,
    count: 7,
  });
  expect(decodeEvent(FRAMES.offline).code).toBe("node_offline");
  expect(offlineNodes(decodeEvent(FRAMES.offline).subject)).toEqual([3, 8]);
  expect(decodeEvent(FRAMES.boot)).toMatchObject({ code: "boot", subject: 6, count: 1 });
  expect(decodeEvent(FRAMES.lost)).toMatchObject({ code: "event_lost", subject: 5, count: 3 });
});

test("decodes diagnostics", () => {
  expect(decodeDiagnostics(FRAMES.diagnostics)).toEqual({
    txErrors: 128,
    rxErrors: 9,
    resets: 4,
    resetReason: 9,
  });
});

function frame(canId: number, word: number, seconds: number, more: Partial<Frame> = {}): Frame {
  const ms = seconds * 1000;
  return { canId, word, count: 0, capped: false, frames: 1, firstMs: ms, lastMs: ms, ...more };
}

test("reports what failed on each node, once however often", () => {
  const report = buildReport(
    [
      frame(0xd0, FRAMES.statusOk, 1),
      frame(0xd1, FRAMES.statusOk, 1),
      frame(0xd1, FRAMES.statusBad, 2),
      frame(0xd1, FRAMES.statusBad, 3),
      frame(0xd5, FRAMES.statusOk, 1),
      frame(0xe0, FRAMES.offline, 4),
      frame(0xe0, FRAMES.lost, 5, { count: 3 }),
      frame(0xe1, FRAMES.sensorRead, 6, { count: 7 }),
      frame(0xe1, FRAMES.sensorRead, 9, { count: 500, capped: true }),
      frame(0xe5, FRAMES.boot, 40, { count: 1 }),
    ],
    RUN,
    SIGNALS,
  );

  expect(report.firmware).toBe("current");
  expect(report.nodes.map(({ node, state }) => [node, state])).toEqual([
    ["master", "ok"],
    ["brake_node_1", "failing"],
    ["mpu_node_3", "offline"],
    ["engine_node_5", "warning"],
    ["rear_shock_node_8", "offline"],
  ]);
  expect(report.nodes[1].timeline).toEqual([
    { from: 0, to: 2, level: "ok" },
    { from: 2, to: 4, level: "failing" },
  ]);

  const rows = new Map(report.problems.map((problem) => [problem.title, problem]));
  expect(rows.get("Never responded")).toMatchObject({
    nodes: ["mpu_node_3", "rear_shock_node_8"],
    from: null,
  });
  expect(rows.get("Sensor gives no readings")).toMatchObject({
    nodes: ["brake_node_1"],
    signals: ["rear_brake_pressure"],
    count: 507,
    atLeast: true,
    cause: "The node could not read the sensor. (ESP_ERR_TIMEOUT)",
    // The statuses show it before its first event.
    from: 2,
    to: 9,
  });
  expect(rows.get("Sensor failed to start")).toMatchObject({ seconds: 2, from: 2, to: 3 });
  expect(rows.get("Health reports lost")).toMatchObject({ nodes: ["engine_node_5"], count: 3 });
  expect(rows.get("Restarted during the run")).toMatchObject({
    nodes: ["engine_node_5"],
    count: 1,
    from: 40,
    cause: "The firmware stopped responding and the watchdog forced a restart.",
  });
  expect(rows.has("CAN wiring errors")).toBe(true);
});

test("reports the resets counted before the run, and no start as a restart", () => {
  const { problems } = buildReport(
    [
      frame(0xd0, FRAMES.statusOk, 1),
      frame(0xe0, FRAMES.boot, 0.1, { count: 1 }),
      frame(0xf0, FRAMES.diagnostics, 1),
    ],
    RUN,
    SIGNALS,
  );
  expect(problems).toMatchObject([{ title: "Restarted before the run", count: 4, from: null }]);
});

test("tells when a node restarted right after its start", () => {
  const { problems } = buildReport(
    [
      frame(0xd1, FRAMES.statusOk, 1),
      frame(0xe1, FRAMES.boot, 0.5, { count: 1 }),
      frame(0xe1, FRAMES.boot, 3, { count: 1 }),
    ],
    RUN,
    SIGNALS,
  );
  expect(problems).toMatchObject([{ title: "Restarted during the run", count: 1, from: 3, to: 3 }]);
});

test("says what last happened before the run, without a moment in it", () => {
  const { problems } = buildReport(
    [
      frame(0xd0, FRAMES.statusOk, 1),
      frame(0xe0, FRAMES.dropped, -8, { count: 500 }),
      frame(0xe0, FRAMES.dropped, 5, { count: 2 }),
      frame(0xe1, FRAMES.dropped, -8, { count: 3 }),
      frame(0xe1, FRAMES.uncalibrated, -8, { count: 1 }),
      frame(0xe1, FRAMES.boot, -9, { count: 1 }),
    ],
    RUN,
    SIGNALS,
  );
  expect(problems.map(({ title, count, from, to }) => [title, count, from, to])).toEqual([
    ["Readings lost", 2, 5, 5],
    ["Readings lost before the run", 3, null, null],
    ["Analog input not calibrated", 1, null, null],
  ]);
});

test("keeps apart what a node's sensors, or two nodes, do not share", () => {
  const { problems } = buildReport(
    [
      frame(0xd0, FRAMES.statusOk, 1),
      frame(0xd1, FRAMES.statusMixed, 1),
      frame(0xd3, FRAMES.statusMixed, 1),
      frame(0xe1, FRAMES.boot, 40, { count: 1 }),
      frame(0xe3, FRAMES.boot, 41, { count: 1 }),
    ],
    RUN,
    SIGNALS,
  );
  const rows = Map.groupBy(problems, (problem) => problem.title);
  for (const title of ["Sensor gives no readings", "Sensor reads failed"]) {
    expect(rows.get(title)?.map(({ nodes, signals }) => [...nodes, signals.length])).toEqual([
      ["brake_node_1", 1],
      ["mpu_node_3", 1],
    ]);
  }
  expect(rows.get("Restarted during the run")).toMatchObject([
    { nodes: ["brake_node_1", "mpu_node_3"], count: 1, from: 40, to: 41 },
  ]);
});

test("does not call fine a node that records without health frames", () => {
  const { nodes } = buildReport([frame(0xd0, FRAMES.statusOk, 1)], RUN, SIGNALS, [178]);
  expect(nodes).toMatchObject([
    { node: "master", state: "ok" },
    { node: "brake_node_1", state: "unknown", timeline: [] },
  ]);
});

test("decodes nothing from another firmware's frames, or from none", () => {
  // October 2026 versions: recording at bit 26, then at bit 24.
  for (const word of [0x04000000, 0x0102c000]) {
    expect(buildReport([frame(0xd0, word, 1)], RUN, SIGNALS)).toEqual({
      firmware: "older",
      nodes: [],
      problems: [],
    });
  }
  expect(buildReport([], RUN, SIGNALS).firmware).toBe("none");
});
