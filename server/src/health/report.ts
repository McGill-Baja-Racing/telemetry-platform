/** Turns the health frames of a run into how each node did and what failed, when. */
import { CAN_ID_LATITUDE, CAN_ID_LONGITUDE, CAN_ID_SPEED } from "../master/log-format.ts";
import type { Times } from "../recordings/lookup.ts";
import {
  CURRENT_STATUS,
  DIAGNOSTICS_ID,
  decodeDiagnostics,
  decodeEvent,
  decodeStatus,
  ERRORS,
  EVENT_ID,
  FAULTS,
  NODES,
  offlineNodes,
  SENSOR_IDS,
  STATUS_ID,
  subjectCanId,
} from "./decode.ts";
import { EXPLANATIONS, type ProblemCode, RESETS, SENSOR_CHECKS, type Tone } from "./explain.ts";

export type Frame = {
  canId: number;
  /** A status whole, an event without its sequence and count, diagnostics without CAN counters. */
  word: number;
  /** Events only: the sum of their counts, and whether one held as much as a count can. */
  count: number;
  capped: boolean;
  frames: number;
  firstMs: number;
  lastMs: number;
};

type Problem = {
  nodes: string[];
  code: ProblemCode | "restarted";
  tone: Tone;
  title: string;
  effect: string;
  cause: string;
  check?: string;
  signals: string[];
  /** The most times a node counted; 0 for what only a status shows. */
  count: number;
  atLeast: boolean;
  /** The most of a node's statuses, one a second, that had it. */
  seconds: number;
  /** Seconds from the start of the run; null for what happened before it. */
  from: number | null;
  to: number | null;
};

/** `dead` is when none of its sensors gives data. */
const LEVELS = ["ok", "warning", "failing", "dead"] as const;
type NodeState = (typeof LEVELS)[number] | "offline" | "unknown";

type Segment = { from: number; to: number; level: (typeof LEVELS)[number] };

const TIMELINE_STEPS = 240;
/** Statuses come once a second: shorter steps would leave holes. */
const STEP_LEAST_MS = 2000;
const START_SLACK_MS = 5000;
const SPARK_ID = 0x0bc;
const GPS_IDS = [CAN_ID_SPEED, CAN_ID_LATITUDE, CAN_ID_LONGITUDE];

const COMMANDS: Record<number, string> = {
  160: "STOP command",
  161: "START command",
  162: "time message",
  1280: "AiM input",
};

type Seen = {
  firstMs: number;
  lastMs: number;
  count?: number;
  capped?: boolean;
  seconds?: number;
  signal?: string;
  error?: number;
  noReadings?: boolean;
};

type Tally = Required<Omit<Seen, "signal">> & {
  before: boolean;
  node: number;
  code: ProblemCode;
  signals: Set<string>;
};

const LASTING: ProblemCode[] = ["absent", "sensor_init", "adc_uncalibrated"];

const isSensor = (code: ProblemCode) => code === "sensor_init" || code === "sensor_read";

/**
 * Takes the latest first: once something happened during the run, what came before it is left out.
 */
function tallies({ startMs }: Times) {
  const found = new Map<string, Tally>();
  function add(node: number, code: Tally["code"], seen: Seen) {
    const key = `${node} ${code} ${isSensor(code) ? seen.signal : ""}`;
    const before = seen.lastMs < startMs;
    const tally = found.get(key) ?? {
      node,
      code,
      before,
      signals: new Set<string>(),
      count: 0,
      capped: false,
      seconds: 0,
      error: 0,
      noReadings: false,
      firstMs: seen.firstMs,
      lastMs: seen.lastMs,
    };
    if (before && !tally.before) return;
    tally.count += seen.count ?? 0;
    tally.seconds += seen.seconds ?? 0;
    tally.capped ||= seen.capped ?? false;
    tally.noReadings ||= seen.noReadings ?? false;
    tally.error ||= seen.error ?? 0;
    tally.firstMs = Math.min(tally.firstMs, seen.firstMs);
    tally.lastMs = Math.max(tally.lastMs, seen.lastMs);
    if (seen.signal) tally.signals.add(seen.signal);
    found.set(key, tally);
  }
  return { found, add };
}

type Add = ReturnType<typeof tallies>["add"];

function readStatus(frame: Frame, add: Add, names: Names) {
  const node = frame.canId - STATUS_ID;
  const { faults, sensors } = decodeStatus(frame.word);
  const seen = { firstMs: frame.firstMs, lastMs: frame.lastMs, seconds: frame.frames };
  for (const [bit, code] of FAULTS.entries()) {
    // Lost reports belong to the node that lost them, which only the events name.
    if (code !== "event_lost" && faults & (1 << bit)) add(node, code as Tally["code"], seen);
  }
  for (const [slot, state] of sensors.entries()) {
    const sensor = SENSOR_IDS[node]?.[slot];
    if (!state || !sensor) continue;
    const code = state === 3 ? "sensor_init" : "sensor_read";
    add(node, code, { ...seen, signal: names(sensor), noReadings: state === 2 });
  }
}

function readEvent(frame: Frame, add: Add, names: Names) {
  const { code, subject, error } = decodeEvent(frame.word);
  const node = frame.canId - EVENT_ID;
  const { firstMs, lastMs, count, capped } = frame;
  const seen = { firstMs, lastMs, count, capped };
  if (code === undefined || code === "boot") return;
  if (code === "node_offline") {
    // Its count is how many nodes went silent at once, not how many times.
    for (const gone of offlineNodes(subject)) add(gone, code, { firstMs, lastMs });
  } else if (code === "event_lost") {
    add(subject, code, seen);
  } else if (code === "adc_uncalibrated") {
    add(node, code, { ...seen, signal: `GPIO ${subject}` });
  } else {
    const signal = subject ? names(subjectCanId(subject)) : undefined;
    add(node, code, { ...seen, error, signal });
  }
}

type Names = (canId: number) => string;

function namer(signals: Map<number, string>): Names {
  return (canId) => {
    if (canId >= STATUS_ID && canId < DIAGNOSTICS_ID + NODES.length) return "health reports";
    const known = COMMANDS[canId] ?? signals.get(canId);
    return known ?? `CAN 0x${canId.toString(16).toUpperCase().padStart(3, "0")}`;
  };
}

function toProblem(tally: Tally, run: Times): Problem {
  const { node, code, before, count, capped, seconds, error, noReadings } = tally;
  const timed = code !== "absent" && !before;
  const explanation = EXPLANATIONS[code];
  const sensor = isSensor(code);
  return {
    ...explanation,
    ...(noReadings && { tone: "crit", title: "Sensor gives no readings" }),
    ...(sensor && SENSOR_CHECKS[NODES[node]] && { check: SENSOR_CHECKS[NODES[node]] }),
    ...(sensor && error && { cause: `${explanation.cause} (${ERRORS[error]})` }),
    ...(before &&
      !LASTING.includes(code) && {
        title: `${explanation.title} before the run`,
        effect: "It did not happen again during the run.",
      }),
    nodes: [NODES[node]],
    code,
    signals: [...tally.signals],
    count,
    atLeast: capped,
    seconds,
    from: timed ? Math.max(0, tally.firstMs - run.startMs) / 1000 : null,
    to: timed ? (tally.lastMs - run.startMs) / 1000 : null,
  };
}

function extreme(pick: (...values: number[]) => number, a: number | null, b: number | null) {
  return a === null || b === null ? (a ?? b) : pick(a, b);
}

function merged(problems: Problem[]) {
  const rows = new Map<string, Problem>();
  for (const problem of problems) {
    const key = `${problem.code} ${problem.title} ${problem.cause} ${problem.check}`;
    const row = rows.get(key);
    if (!row) rows.set(key, { ...problem });
    else {
      row.nodes = [...new Set([...row.nodes, ...problem.nodes])];
      row.signals = [...new Set([...row.signals, ...problem.signals])];
      row.count = Math.max(row.count, problem.count);
      row.atLeast ||= problem.atLeast;
      row.seconds = Math.max(row.seconds, problem.seconds);
      row.from = extreme(Math.min, row.from, problem.from);
      row.to = extreme(Math.max, row.to, problem.to);
    }
  }
  return [...rows.values()];
}

function restartsOf(node: number, frames: Frame[], run: Times): Problem[] {
  const diagnostics = frames
    .filter((frame) => frame.canId === DIAGNOSTICS_ID + node)
    .map((frame) => ({ ...decodeDiagnostics(frame.word), ms: frame.firstMs }))
    .toSorted((a, b) => a.ms - b.ms);
  const boots = frames
    .filter((frame) => frame.canId === EVENT_ID + node && decodeEvent(frame.word).code === "boot")
    .toSorted((a, b) => a.firstMs - b.firstMs);
  const joined = Math.min(
    ...frames.filter((frame) => frame.canId === STATUS_ID + node).map((frame) => frame.firstMs),
  );
  const [first] = boots;
  const hasStart = first !== undefined && first.firstMs <= joined + START_SLACK_MS;
  const booted = boots.reduce((sum, boot) => sum + boot.count, 0);
  const rebooted = hasStart ? booted - 1 : booted;
  const before = diagnostics[0]?.resets ?? 0;
  const later = diagnostics.filter((frame) => frame.resets > before);
  const during = Math.max(rebooted, ...later.map((frame) => frame.resets - before), 0);

  const restarted = (count: number, reason: number, title: string, effect: string) => ({
    nodes: [NODES[node]],
    code: "restarted" as const,
    tone: "warn" as const,
    title,
    effect,
    ...(RESETS[reason] ?? RESETS[0]),
    signals: [],
    count,
    atLeast: false,
    seconds: 0,
  });
  const problems: Problem[] = [];

  if (during > 0) {
    const restarts = hasStart && first.count === 1 ? boots.slice(1) : boots;
    const last = restarts.toSorted((a, b) => a.lastMs - b.lastMs).at(-1);
    const times = last
      ? restarts.map((boot) => (hasStart && boot === first ? boot.lastMs : boot.firstMs))
      : later.map((frame) => frame.ms);
    const reason = last ? decodeEvent(last.word).subject : (later.at(-1)?.resetReason ?? 0);
    problems.push({
      ...restarted(during, reason, "Restarted during the run", "Nothing sent while restarting."),
      from: (Math.min(...times) - run.startMs) / 1000,
      to: (Math.max(...times, last?.lastMs ?? 0) - run.startMs) / 1000,
    });
  }
  if (before > 0) {
    const effect = "Restarted since the car was powered on.";
    problems.push({
      ...restarted(before, diagnostics[0].resetReason, "Restarted before the run", effect),
      from: null,
      to: null,
    });
  }
  return problems;
}

/** How long a step of a run's timeline is: frames closer than that need not be told apart. */
export function timelineStepMs({ startMs, endMs }: Times) {
  return Math.max(STEP_LEAST_MS, (endMs - startMs) / TIMELINE_STEPS);
}

function timelineOf(statuses: Frame[], run: Times): Segment[] {
  const { startMs, endMs } = run;
  const stepMs = timelineStepMs(run);
  const steps = new Map<number, number>();
  for (const frame of statuses) {
    const level = decodeStatus(frame.word).health;
    const last = Math.floor((frame.lastMs - startMs) / stepMs);
    for (let step = Math.floor((frame.firstMs - startMs) / stepMs); step <= last; step++) {
      steps.set(step, Math.max(level, steps.get(step) ?? 0));
    }
  }
  const segments: Segment[] = [];
  for (const [step, level] of [...steps].toSorted(([a], [b]) => a - b)) {
    const from = (step * stepMs) / 1000;
    const to = Math.min(((step + 1) * stepMs) / 1000, (endMs - startMs) / 1000);
    const previous = segments.at(-1);
    if (previous?.level === LEVELS[level] && from - previous.to < 0.001) previous.to = to;
    else segments.push({ from, to, level: LEVELS[level] });
  }
  return segments;
}

function nodeOfSignal(canId: number) {
  if (GPS_IDS.includes(canId)) return 0;
  if (canId === SPARK_ID) return 5;
  const sensor = Object.entries(SENSOR_IDS).find(([, ids]) => ids.includes(canId));
  return sensor && Number(sensor[0]);
}

function stateOf(statuses: Frame[], problems: Problem[]): NodeState {
  const silent = problems.some(({ code }) => code === "node_offline" || code === "absent");
  if (statuses.length === 0) return silent ? "offline" : "unknown";
  const restarted = problems.some((problem) => problem.code === "restarted");
  const reported = statuses.map((frame) => decodeStatus(frame.word).health);
  return LEVELS[Math.max(...reported, silent ? 2 : 0, restarted ? 1 : 0)];
}

/**
 * `signals` names the signals by CAN ID, and `recorded` lists the ones with samples in the run:
 * a node that sent some and no health frame is not reported as fine.
 */
export function buildReport(
  frames: Frame[],
  run: Times,
  signals: Map<number, string>,
  recorded: number[] = [],
) {
  const statuses = frames.filter((frame) => frame.canId < EVENT_ID);
  if (statuses.length === 0) return { firmware: "none" as const, nodes: [], problems: [] };
  if (!statuses.some((frame) => frame.word & CURRENT_STATUS)) {
    return { firmware: "older" as const, nodes: [], problems: [] };
  }

  const names = namer(signals);
  const { found, add } = tallies(run);
  for (const frame of statuses) readStatus(frame, add, names);
  const events = frames
    .filter((frame) => frame.canId >= EVENT_ID && frame.canId < DIAGNOSTICS_ID)
    .toSorted((a, b) => b.lastMs - a.lastMs);
  for (const frame of events) readEvent(frame, add, names);

  const heard = new Set(statuses.map((frame) => frame.canId - STATUS_ID));
  const problems = [
    ...[...found.values()].map((tally) => {
      const absent = tally.code === "node_offline" && !heard.has(tally.node);
      return toProblem(absent ? { ...tally, code: "absent" } : tally, run);
    }),
    ...NODES.flatMap((_, node) => restartsOf(node, frames, run)),
  ];

  const sending = new Set(recorded.map(nodeOfSignal));
  const nodes = NODES.flatMap((node, number) => {
    const own = statuses.filter((frame) => frame.canId === STATUS_ID + number);
    const its = problems.filter((problem) => problem.nodes.includes(node));
    if (own.length === 0 && its.length === 0 && !sending.has(number)) return [];
    return [{ node, state: stateOf(own, its), timeline: timelineOf(own, run) }];
  });

  const at = (problem: Problem) => problem.from ?? Number.MAX_VALUE;
  const rows = merged(problems).toSorted(
    (a, b) => Number(b.tone === "crit") - Number(a.tone === "crit") || at(a) - at(b),
  );
  return { firmware: "current" as const, nodes, problems: rows };
}
