import { shallowRef } from "vue";
import type { ChartSeries } from "./components/chart/types.ts";
import { teamNamed } from "./navigation.ts";

/**
 * How the app shows the signals the car sends, until someone chooses otherwise in the app; the
 * server already gives their values in physical units. Signals with the same `chart` share one
 * chart. A signal missing here is shown under its own name.
 */
type Style = { label: string; short: string; color: string; chart: string; digits?: number };

const styles: Record<string, Style> = {
  mpu_accel_x: {
    label: "Acceleration X",
    short: "X",
    color: "axis-x",
    chart: "Acceleration",
    digits: 2,
  },
  mpu_accel_y: {
    label: "Acceleration Y",
    short: "Y",
    color: "axis-y",
    chart: "Acceleration",
    digits: 2,
  },
  mpu_accel_z: {
    label: "Acceleration Z",
    short: "Z",
    color: "axis-z",
    chart: "Acceleration",
    digits: 2,
  },
  mpu_gyro_x: { label: "Rotation rate X", short: "X", color: "axis-x", chart: "Rotation rate" },
  mpu_gyro_y: { label: "Rotation rate Y", short: "Y", color: "axis-y", chart: "Rotation rate" },
  mpu_gyro_z: { label: "Rotation rate Z", short: "Z", color: "axis-z", chart: "Rotation rate" },
  front_brake_pressure: {
    label: "Front brake pressure",
    short: "Front",
    color: "brakes",
    chart: "Brake pressure",
  },
  rear_brake_pressure: {
    label: "Rear brake pressure",
    short: "Rear",
    color: "rear-brake",
    chart: "Brake pressure",
  },
  engine_rpm: {
    label: "Engine speed",
    short: "Engine",
    color: "powertrain",
    chart: "Engine speed",
  },
  engine_rpm_aim: {
    label: "Engine speed, AiM",
    short: "AiM",
    color: "electronics",
    chart: "Engine speed",
  },
  front_lin_pot_1: {
    label: "Front shock 1",
    short: "1",
    color: "suspension",
    chart: "Front shocks",
  },
  front_lin_pot_2: {
    label: "Front shock 2",
    short: "2",
    color: "axis-y",
    chart: "Front shocks",
  },
  rear_lin_pot_1: {
    label: "Rear shock 1",
    short: "1",
    color: "suspension",
    chart: "Rear shocks",
  },
  rear_lin_pot_2: {
    label: "Rear shock 2",
    short: "2",
    color: "axis-y",
    chart: "Rear shocks",
  },
  bearing_rpm: {
    label: "Gearbox bearing",
    short: "Bearing",
    color: "gearbox",
    chart: "Gearbox bearing",
  },
  gps_speed: {
    label: "GPS speed",
    short: "Speed",
    color: "drivers",
    chart: "GPS speed",
    digits: 1,
  },
};

/** Signals that have no chart, and so no style. */
const otherLabels: Record<string, string> = {
  gps_latitude: "GPS latitude",
  gps_longitude: "GPS longitude",
};

/** Calculated signals by key, such as `calc_3`, as the formulas loaded last name them. */
const calculated = shallowRef(new Map<string, { name: string; team: string }>());

export function nameCalculated(formulas: { key: string; name: string; team: string }[]) {
  calculated.value = new Map(formulas.map((formula) => [formula.key, formula]));
}

/** A calculated signal's name and team, or none for a signal of the car. */
export const calculatedOf = (name: string) => calculated.value.get(name);

/** What someone chose for a signal, by its name, or for a board, by its `boardKey`. */
export type Chosen = {
  key: string;
  label: string | null;
  chart: string | null;
  digits: number | null;
};
const chosen = shallowRef(new Map<string, Chosen>());

export function nameSignals(list: Chosen[]) {
  chosen.value = new Map(list.map((each) => [each.key, each]));
}

const readable = (name: string) =>
  name.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());

/** A signal's name for people, such as "Acceleration X", or else its key made readable. */
export const signalLabel = (name: string) => chosen.value.get(name)?.label ?? builtInLabel(name);

function builtInLabel(name: string) {
  const known = styles[name]?.label ?? otherLabels[name] ?? calculated.value.get(name)?.name;
  return known ?? readable(name);
}

const nodes: Record<string, string> = {
  mpu_node_3: "IMU node",
  brake_node_1: "Brake node",
  engine_node_5: "Engine node",
  encoder_node_4: "Encoder node",
  master_gps: "Logger, GPS",
  master: "Logger",
  adc_node_6: "ADC node",
  front_shock_node_7: "Front shock node",
  rear_shock_node_8: "Rear shock node",
  aim_evo4s: "AiM dash",
  calculated: "Calculated",
  unknown: "Unknown CAN IDs",
};

export const boardKey = (node: string) => `node/${node}`;

const builtInNode = (node: string) => nodes[node] ?? readable(node);

/** The board's name for people: the one chosen in the app, else the built-in one. */
export const nodeLabel = (node: string) =>
  chosen.value.get(boardKey(node))?.label ?? builtInNode(node);

/** How the app shows a signal by itself; `chart` is none for one alone on its chart. */
export function builtInSignal(name: string) {
  const { chart, digits = 0 } = styles[name] ?? {};
  return { label: builtInLabel(name), chart, digits };
}

/** The boards that have a name of their own. */
export const builtInBoard = (node: string) => (node in order ? undefined : builtInNode(node));

/** GPS position goes on the map, and a spark event is always 1. */
const notCharted = ["gps_latitude", "gps_longitude", "engine_spark"];
/** Node health frames are packed bits, which no chart makes readable (#11). */
const healthNode = "node_health";

const spareColors = ["chassis", "electronics", "info", "suspension"];
const moreColors = ["drivers", "powertrain", "brakes", "gearbox", "axis-y", "rear-brake"];
const order: Record<string, number> = { calculated: 1, unknown: 2 };

/** `node` is the name for people of the `board` that sends it. */
export type Signal = Required<Style> & { name: string; board: string; node: string; unit: string };

/** Signals put on one chart can have the same colour, or units that do not share an axis. */
function fitted(signal: Signal, before: Signal[]): Signal {
  const other = before.find(({ chart }) => chart === signal.chart);
  const chart =
    other && other.unit !== signal.unit
      ? `${signal.chart}, ${signal.unit || "no unit"}`
      : signal.chart;
  const taken = before.filter((each) => each.chart === chart).map(({ color }) => color);
  const color = [signal.color, ...spareColors, ...moreColors].find((each) => !taken.includes(each));
  return { ...signal, chart, color: color ?? signal.color };
}

/**
 * The signals that can be charted, grouped by the node that sends them: the sensors in CAN ID
 * order, then calculated signals and unknown CAN IDs.
 */
export function chartableSignals(signals: { name: string; node: string; units: string }[]) {
  const charted = signals
    .filter((signal) => !notCharted.includes(signal.name) && signal.node !== healthNode)
    .toSorted((a, b) => (order[a.node] ?? 0) - (order[b.node] ?? 0));
  const list: Signal[] = [];
  for (const [index, { name, node, units }] of charted.entries()) {
    const choice = chosen.value.get(name);
    const label = signalLabel(name);
    const team = calculated.value.get(name)?.team;
    const style = styles[name] ?? {
      label,
      short: label,
      color: teamNamed(team)?.color ?? spareColors[index % spareColors.length],
      chart: label,
      digits: team ? 2 : 0,
    };
    const signal = {
      ...style,
      ...(choice?.label && { label, short: label }),
      chart: choice?.chart ?? style.chart,
      digits: choice?.digits ?? style.digits ?? 0,
      name,
      board: node,
      node: nodeLabel(node),
      unit: units,
    };
    list.push(fitted(signal, list));
  }
  return Map.groupBy(list, (signal) => signal.node);
}

/** A chart for each group of the signals that share one, with a line per signal. */
export function chartsOf(signals: Signal[], values: Record<string, ChartSeries["values"]>) {
  return [...Map.groupBy(signals, (signal) => signal.chart)].map(([title, list]) => ({
    title,
    unit: list[0].unit,
    digits: list[0].digits,
    names: list.map((signal) => signal.name),
    series: list.map(
      ({ name, short, color }): ChartSeries => ({ label: short, color, values: values[name] }),
    ),
  }));
}
