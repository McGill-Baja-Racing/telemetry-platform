/** Effects and checks come from the firmware's comments and HARDWARE.md: add nothing else. */
import type { Code } from "./decode.ts";

export type Tone = "warn" | "crit";

/** `absent` is a `node_offline` of a node that the whole run never heard. */
export type ProblemCode = Exclude<Code, "boot" | "node_offline"> | "node_offline" | "absent";

type Explanation = {
  tone: Tone;
  title: string;
  effect: string;
  check?: string;
};

const WIRING = "Check the CAN wiring, the common ground and both 120 Ω terminations";
const SENSOR = "Check the sensor's wiring and connector";
const CONNECTION = "Check the power, the CAN connector and the common ground";

export const EXPLANATIONS: Record<ProblemCode, Explanation> = {
  samples_missed: {
    tone: "warn",
    title: "Sampling fell behind",
    effect: "The node ran late: some readings were never taken",
  },
  samples_dropped: {
    tone: "warn",
    title: "Readings lost",
    effect: "They were taken but never reached the log",
    check: "Look for CAN or SD card problems in the same run",
  },
  bad_timestamp: {
    tone: "crit",
    title: "Readings with impossible times",
    effect: "The node's clock was out of step: the logger drops the engine's readings",
  },
  no_time_sync: {
    tone: "crit",
    title: "Lost the logger's clock",
    effect: "Readings may not line up in time with the others",
    check: "Check that the node still hears the logger on CAN",
  },
  can_tx: {
    tone: "warn",
    title: "CAN messages not sent",
    effect: "The CAN controller refused them or timed out",
    check: WIRING,
  },
  can_rx_overflow: {
    tone: "warn",
    title: "CAN messages missed",
    effect: "They arrived faster than they were read",
  },
  can_no_ack: {
    tone: "warn",
    title: "Nobody answers on CAN",
    effect: "Messages sent reach no one",
    check: "Check the CAN wires and that the other nodes are powered",
  },
  can_bus_error: {
    tone: "warn",
    title: "CAN wiring errors",
    effect: "Noise or a short damages messages, which are sent again",
    check: WIRING,
  },
  can_passive: {
    tone: "crit",
    title: "Too many CAN errors",
    effect: "Close to dropping off the CAN bus",
    check: WIRING,
  },
  can_bus_off: {
    tone: "crit",
    title: "Dropped off the CAN bus",
    effect: "Nothing sent or received until recovery",
    check: WIRING,
  },
  sd_write: {
    tone: "crit",
    title: "SD card write failed",
    effect: "Readings or GPS times may be missing from this log",
    check: "Check that the card is seated, powered and formatted as FAT",
  },
  gps_no_data: {
    tone: "crit",
    title: "Nothing from the GPS",
    effect: "No speed, position or time of day",
    check: "Check the receiver's power and its TX wire to the logger (GPIO33)",
  },
  gps_no_fix: {
    tone: "warn",
    title: "GPS had no position",
    effect: "No speed until it sees enough satellites",
    check: "Give the GPS antenna a clear view of the sky",
  },
  event_lost: {
    tone: "crit",
    title: "Health reports lost",
    effect: "Some problems may be missing from this list",
  },
  sensor_init: {
    tone: "crit",
    title: "Sensor failed to start",
    effect: "No readings from it",
    check: SENSOR,
  },
  sensor_read: {
    tone: "warn",
    title: "Sensor reads failed",
    effect: "Some readings are missing",
    check: SENSOR,
  },
  adc_uncalibrated: {
    tone: "warn",
    title: "Analog input not calibrated",
    effect: "The chip has no calibration for it: values are approximate",
  },
  node_offline: {
    tone: "crit",
    title: "Stopped responding",
    effect: "Silent for over 3 s: a power cut, a loose connector or a restart",
    check: CONNECTION,
  },
  absent: {
    tone: "crit",
    title: "Never responded",
    effect: "No power, unplugged, or not on the car",
    check: CONNECTION,
  },
};

export const SENSOR_CHECKS: Record<string, string> = {
  mpu_node_3: "Check 3V3, ground, SDA, SCL, CS held high and the pull-ups",
};

const WATCHDOG = { effect: "The firmware stopped responding and the watchdog forced a restart" };

/** By `esp_reset_reason_t`. */
export const RESETS: { effect: string; check?: string }[] = [
  { effect: "The chip does not say why" },
  { effect: "The power was cut and came back", check: "Check the power wire and connector" },
  { effect: "The reset pin was pulled" },
  { effect: "The firmware restarted itself" },
  { effect: "The firmware crashed" },
  WATCHDOG,
  WATCHDOG,
  WATCHDOG,
  { effect: "Woke from deep sleep" },
  {
    effect: "The supply voltage dipped too low (brownout)",
    check: "Check the power supply and ground",
  },
  { effect: "Reset over SDIO" },
  { effect: "Reset over USB" },
  { effect: "Reset over JTAG" },
  { effect: "Reset by an efuse error" },
  { effect: "Reset by a power glitch", check: "Check the power supply and ground" },
  { effect: "The processor locked up" },
];
