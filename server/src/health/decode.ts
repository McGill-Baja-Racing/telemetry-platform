/**
 * The node health frames of ESP32DataLogger `protocol/app_protocol.h`, as on its `main`. A log
 * keeps a frame's 4-byte payload as the sample's value, a signed int32: `word` is those 32 bits.
 */

export const STATUS_ID = 0x0d0;
export const EVENT_ID = 0x0e0;
export const DIAGNOSTICS_ID = 0x0f0;

/** By node number; 0 is the master, which reports its own SD card and GPS. */
export const NODES = [
  "master",
  "brake_node_1",
  "node_2",
  "mpu_node_3",
  "encoder_node_4",
  "engine_node_5",
  "adc_node_6",
  "front_shock_node_7",
  "rear_shock_node_8",
];

/**
 * The car keeps the events made while idle and writes them in the next log with the time they
 * happened, so they can be older than the run.
 */
export const isEventOrDiagnostics = (canId: number) =>
  canId >= EVENT_ID && canId < DIAGNOSTICS_ID + NODES.length;

/** `health_code_t`: the codes before `boot` are faults, and also bits of a status. */
const CODES = [
  "samples_missed",
  "samples_dropped",
  "bad_timestamp",
  "no_time_sync",
  "can_tx",
  "can_rx_overflow",
  "can_no_ack",
  "can_bus_error",
  "can_passive",
  "can_bus_off",
  "sd_write",
  "gps_no_data",
  "gps_no_fix",
  "event_lost",
  "boot",
  "sensor_init",
  "sensor_read",
  "adc_uncalibrated",
  "node_offline",
] as const;

export type Code = (typeof CODES)[number];

export const FAULTS = CODES.slice(0, CODES.indexOf("boot"));

/** `health_error_t`, by the ESP-IDF names the firmware prints. */
export const ERRORS = [
  "ESP_OK",
  "ESP_FAIL",
  "ESP_ERR_NO_MEM",
  "ESP_ERR_INVALID_ARG",
  "ESP_ERR_INVALID_STATE",
  "ESP_ERR_NOT_FOUND",
  "ESP_ERR_TIMEOUT",
  "ESP_ERR_INVALID_RESPONSE",
  "another error",
];

/** The sample IDs behind a node's sensor slots, as `protocol_slot_sensor_id()` lists them. */
export const SENSOR_IDS: Record<number, number[]> = {
  1: [0x0b1, 0x0b2],
  3: [0x0b3, 0x0b4, 0x0b5, 0x0b6, 0x0b7, 0x0b8],
  4: [0x0b9],
  5: [0x0bb],
  6: [0x0ba],
  7: [0x0bd, 0x0be],
  8: [0x0bf, 0x0c9],
};

/** Of an event: the bits that say what happened, and the ones above them, how many times. */
export const EVENT_KIND_BITS = 0x1ffff;
export const EVENT_COUNT_SHIFT = 23;
export const EVENT_COUNT_MAX = 0x1ff;
/** Of diagnostics, the bits about resets: the others count CAN errors. */
export const RESET_BITS = 0xffff0000;

export function decodeStatus(word: number) {
  return {
    faults: word & 0x1ffff,
    /** `node_health_t`: 0 ok, 1 warning, 2 error, 3 critical. */
    health: (word >>> 17) & 0x3,
    /** `sensor_state_t` by slot: 0 ok, 1 some reads failed, 2 no readings, 3 failed to start. */
    sensors: Array.from({ length: 6 }, (_, slot) => (word >>> (20 + 2 * slot)) & 0x3),
  };
}

/**
 * Set in a status packed by today's firmware: a log only holds frames sent while recording, and the
 * versions of October 2026 put that bit elsewhere.
 */
export const CURRENT_STATUS = 1 << 19;

export function decodeEvent(word: number) {
  return {
    code: CODES[word & 0x1f],
    error: (word >>> 5) & 0xf,
    subject: (word >>> 9) & 0xff,
    count: word >>> EVENT_COUNT_SHIFT,
  };
}

export function decodeDiagnostics(word: number) {
  return {
    txErrors: word & 0xff,
    rxErrors: (word >>> 8) & 0xff,
    resets: (word >>> 16) & 0xff,
    resetReason: word >>> 24,
  };
}

/** The nodes of a `node_offline` subject: bits 1 to 7 are nodes 1 to 7, and bit 0 node 8. */
export function offlineNodes(mask: number) {
  return NODES.map((_, node) => node).filter((node) => node > 0 && mask & (1 << (node % 8)));
}

/** GPS and AiM IDs do not fit a subject's byte and travel as 0x70 to 0x74. */
export function subjectCanId(subject: number) {
  if (subject >= 0x70 && subject <= 0x72) return 0x700 + subject - 0x70;
  if (subject === 0x73) return 0x500;
  return subject === 0x74 ? 0x703 : subject;
}
