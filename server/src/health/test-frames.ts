/**
 * The 4-byte payloads of health frames, packed by the C compiler from the structs and codes of
 * ESP32DataLogger `protocol/app_protocol.h`.
 */
export const FRAMES = {
  /** A healthy node, recording. */
  statusOk: 0x00080000,
  /** CAN_BUS_ERROR and SD_WRITE; sensor slot 0 failed to start, slot 1 without readings. */
  statusBad: 0x00bc0480,
  /** Sensor slot 0 with some failed reads, slot 1 without readings. */
  statusMixed: 0x009c0000,
  /** SAMPLES_DROPPED of GPS latitude, sequence 63, 511 times: -73215 as an int32. */
  dropped: 0xfffee201,
  /** SENSOR_READ of 0x0B2, 7 times, ESP_ERR_TIMEOUT. */
  sensorRead: 0x038564d0,
  /** NODE_OFFLINE: nodes 3 and 8. */
  offline: 0x01001212,
  /** BOOT after a task watchdog reset. */
  boot: 0x00800c0e,
  /** EVENT_LOST: 3 reports of node 5. */
  lost: 0x01800a0d,
  /** ADC_UNCALIBRATED: GPIO 1. */
  uncalibrated: 0x00800211,
  /** 128 transmit and 9 receive errors, 4 resets, the last a brownout. */
  diagnostics: 0x09040980,
};
