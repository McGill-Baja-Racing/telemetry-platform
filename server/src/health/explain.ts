/**
 * What each health code means for someone who is not from electronics. Causes come from the
 * firmware's comments, and what to check from them and from its `docs/HARDWARE.md`: add nothing
 * that they do not say.
 */
import type { Code } from "./decode.ts";

export type Tone = "warn" | "crit";

/** `absent` is a `node_offline` of a node that the whole run never heard. */
export type ProblemCode = Exclude<Code, "boot" | "node_offline"> | "node_offline" | "absent";

type Explanation = {
  tone: Tone;
  title: string;
  effect: string;
  cause: string;
  check?: string;
};

const WIRING = "Check the CAN wiring, the common ground and a 120 Ω termination at each end.";
const SENSOR = "Check the sensor's wiring and connector.";
const CONNECTION = "Check the power, the CAN connector and the common ground.";

export const EXPLANATIONS: Record<ProblemCode, Explanation> = {
  samples_missed: {
    tone: "warn",
    title: "Sampling fell behind",
    effect: "Some readings were never taken.",
    cause: "The node's sampling loop ran late and skipped sample periods.",
  },
  samples_dropped: {
    tone: "warn",
    title: "Readings lost",
    effect: "Readings that were taken never reached the log.",
    cause: "A queue filled up faster than it emptied, or a write to the SD card failed.",
    check: "Look for CAN or SD card problems in the same run.",
  },
  bad_timestamp: {
    tone: "crit",
    title: "Readings with impossible times",
    effect: "Readings were stamped before the clock started: the logger drops the engine's.",
    cause: "The node's clock was not in step with the logger's.",
  },
  no_time_sync: {
    tone: "crit",
    title: "Lost the logger's clock",
    effect: "Readings may not line up in time with the others.",
    cause: "No time message from the logger for over 1 s.",
    check: "Check that the node still hears the logger on CAN.",
  },
  can_tx: {
    tone: "warn",
    title: "CAN messages not sent",
    effect: "Some messages never left.",
    cause: "The CAN controller refused a message or timed out.",
    check: WIRING,
  },
  can_rx_overflow: {
    tone: "warn",
    title: "CAN messages missed",
    effect: "Messages arrived faster than they were read and were lost.",
    cause: "The CAN receive queue overflowed.",
  },
  can_no_ack: {
    tone: "warn",
    title: "Nobody answers on CAN",
    effect: "Messages sent reach no one.",
    cause: "An open wire, or no other node on the bus.",
    check: "Check the CAN wires and that the other nodes are powered.",
  },
  can_bus_error: {
    tone: "warn",
    title: "CAN wiring errors",
    effect: "Messages are damaged on the way and have to be sent again.",
    cause: "Noise or a short on the CAN bus.",
    check: WIRING,
  },
  can_passive: {
    tone: "crit",
    title: "Too many CAN errors",
    effect: "Close to dropping off the CAN bus.",
    cause: "The CAN error counter passed the error passive limit.",
    check: WIRING,
  },
  can_bus_off: {
    tone: "crit",
    title: "Dropped off the CAN bus",
    effect: "Nothing sent or received until recovery.",
    cause: "Too many CAN errors.",
    check: WIRING,
  },
  sd_write: {
    tone: "crit",
    title: "SD card write failed",
    effect: "Readings or GPS times may be missing from this log.",
    cause: "A write to the card failed, or a log file was lost.",
    check: "Check that the card is seated, powered and formatted as FAT.",
  },
  gps_no_data: {
    tone: "crit",
    title: "Nothing from the GPS",
    effect: "No speed, position or time of day.",
    cause: "No bytes from the GPS receiver for 3 s.",
    check: "Check the receiver's power and its TX wire to the logger (GPIO33).",
  },
  gps_no_fix: {
    tone: "warn",
    title: "GPS had no position",
    effect: "No speed or position.",
    cause: "No position fix for 3 s: the receiver has to see enough satellites.",
    check: "Give the GPS antenna a clear view of the sky.",
  },
  event_lost: {
    tone: "crit",
    title: "Health reports lost",
    effect: "Some problems may be missing from this list.",
    cause: "Some health reports did not reach the logger.",
  },
  sensor_init: {
    tone: "crit",
    title: "Sensor failed to start",
    effect: "No readings from it.",
    cause: "The node could not start the sensor.",
    check: SENSOR,
  },
  sensor_read: {
    tone: "warn",
    title: "Sensor reads failed",
    effect: "Some readings are missing.",
    cause: "The node could not read the sensor.",
    check: SENSOR,
  },
  adc_uncalibrated: {
    tone: "warn",
    title: "Analog input not calibrated",
    effect: "Values are approximate.",
    cause: "The chip has no calibration for it, so the raw conversion is used.",
  },
  node_offline: {
    tone: "crit",
    title: "Stopped responding",
    effect: "Readings stop for a while.",
    cause: "The logger heard nothing for 3 s: a power cut, a loose connector or a restart.",
    check: CONNECTION,
  },
  absent: {
    tone: "crit",
    title: "Never responded",
    effect: "No readings in this run.",
    cause: "No power, unplugged, or not on the car.",
    check: CONNECTION,
  },
};

/** The IMU's driver says what to check when it does not answer. */
export const SENSOR_CHECKS: Record<string, string> = {
  mpu_node_3: "Check 3V3, ground, SDA, SCL, CS held high and the pull-ups.",
};

const WATCHDOG = { cause: "The firmware stopped responding and the watchdog forced a restart." };

/** By `esp_reset_reason_t`. */
export const RESETS: { cause: string; check?: string }[] = [
  { cause: "The chip does not say why." },
  { cause: "The power was cut and came back.", check: "Check the power wire and connector." },
  { cause: "The reset pin was pulled." },
  { cause: "The firmware restarted itself." },
  { cause: "The firmware crashed." },
  WATCHDOG,
  WATCHDOG,
  WATCHDOG,
  { cause: "Woke from deep sleep." },
  {
    cause: "The supply voltage dipped too low (brownout).",
    check: "Check the power supply and ground.",
  },
  { cause: "Reset over SDIO." },
  { cause: "Reset over USB." },
  { cause: "Reset over JTAG." },
  { cause: "Reset by an efuse error." },
  { cause: "Reset by a power glitch.", check: "Check the power supply and ground." },
  { cause: "The processor locked up." },
];
