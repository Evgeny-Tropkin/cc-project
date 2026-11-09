import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const samplePath = resolve(process.cwd(), "data/samples/position-report.sample.json");
const sampleFirstLine = readFileSync(samplePath, "utf8").split(/\r?\n/, 1)[0];
if (!sampleFirstLine) throw new Error("AIS sample file is empty");
const sample: unknown = JSON.parse(sampleFirstLine);

/** Explicitly synthetic AIS inputs derived from the saved provider sample. */
export type AisMessage = {
  ok: boolean;
  raw: {
    MetaData: Record<string, unknown>;
    MessageType: string;
    Message: { PositionReport: Record<string, unknown> };
  };
  collectedAt: string;
};

const base = sample as AisMessage;

function synthetic(
  name: string,
  update: (message: AisMessage) => void,
): AisMessage {
  // The descriptive name is repeated in the exported case key, not provider data.
  void name;
  const message = structuredClone(base);
  update(message);
  return message;
}

export const positionReportCases = {
  /** Saved sample, retained unchanged as the known-good provider input. */
  savedSample: base,
  /** Synthetic variants: each is derived from the saved sample. */
  synthetic: {
    noShipName: synthetic("synthetic-no-ship-name", (message) => {
      delete message.raw.MetaData.ShipName;
    }),
    whitespaceShipName: synthetic("synthetic-whitespace-ship-name", (message) => {
      message.raw.MetaData.ShipName = "   ";
    }),
    zeroSpeed: synthetic("synthetic-zero-speed", (message) => {
      message.raw.Message.PositionReport.Sog = 0;
    }),
    excessiveSpeed: synthetic("synthetic-excessive-speed", (message) => {
      message.raw.Message.PositionReport.Sog = 102.3;
    }),
    negativeSpeed: synthetic("synthetic-negative-speed", (message) => {
      message.raw.Message.PositionReport.Sog = -1;
    }),
    missingSpeed: synthetic("synthetic-missing-speed", (message) => {
      delete message.raw.Message.PositionReport.Sog;
    }),
    course360: synthetic("synthetic-course-360", (message) => {
      message.raw.Message.PositionReport.Cog = 360;
    }),
    latitude91: synthetic("synthetic-latitude-91", (message) => {
      message.raw.Message.PositionReport.Latitude = 91;
    }),
    longitude181: synthetic("synthetic-longitude-181", (message) => {
      message.raw.Message.PositionReport.Longitude = 181;
    }),
    outsideBounds: synthetic("synthetic-outside-bounds", (message) => {
      message.raw.Message.PositionReport.Latitude = 95;
      message.raw.Message.PositionReport.Longitude = -200;
    }),
    stringLatitude: synthetic("synthetic-string-latitude", (message) => {
      message.raw.Message.PositionReport.Latitude = "51.01659";
    }),
    missingMmsi: synthetic("synthetic-missing-mmsi", (message) => {
      delete message.raw.MetaData.MMSI;
    }),
    emptyMmsi: synthetic("synthetic-empty-mmsi", (message) => {
      message.raw.MetaData.MMSI = "";
    }),
    invalidTimestamp: synthetic("synthetic-invalid-timestamp", (message) => {
      message.raw.MetaData.time_utc = "not-a-timestamp";
    }),
  },
} as const;

/** Build an independent valid report input for collector sequence tests. */
export function syntheticReport(
  mmsi: number,
  timestamp: string,
  latitude: number,
  longitude: number,
  overrides: {
    shipName?: string | null;
    sog?: number;
    cog?: number;
  } = {},
): AisMessage {
  const message = structuredClone(base);
  message.raw.MetaData.MMSI = mmsi;
  message.raw.MetaData.MMSI_String = mmsi;
  message.raw.MetaData.time_utc = timestamp;
  message.raw.MetaData.latitude = latitude;
  message.raw.MetaData.longitude = longitude;
  message.raw.Message.PositionReport.UserID = mmsi;
  message.raw.Message.PositionReport.Latitude = latitude;
  message.raw.Message.PositionReport.Longitude = longitude;
  if ("shipName" in overrides) message.raw.MetaData.ShipName = overrides.shipName;
  if ("sog" in overrides) message.raw.Message.PositionReport.Sog = overrides.sog;
  if ("cog" in overrides) message.raw.Message.PositionReport.Cog = overrides.cog;
  return message;
}

/** Explicit input sequences for the collector's deduplication/freshness cases. */
export const collectorCases = {
  duplicateSameReport: [
    syntheticReport(538011719, "2026-11-04 17:03:46.083786415 +0000 UTC", 51.01659, 1.42598),
    syntheticReport(538011719, "2026-11-04 17:03:46.083786415 +0000 UTC", 51.01659, 1.42598),
  ],
  newerThenOlder: [
    syntheticReport(538011719, "2026-01-01 12:01:00 +0000 UTC", 51.2, 1.7),
    syntheticReport(538011719, "2026-01-01 12:00:00 +0000 UTC", 51.1, 1.6),
  ],
  equalTimestampDifferentPositions: [
    syntheticReport(538011719, "2026-01-01 12:00:00 +0000 UTC", 51.1, 1.6),
    syntheticReport(538011719, "2026-01-01 12:00:00 +0000 UTC", 51.2, 1.7),
  ],
  repeatedVessel100Reports: Array.from({ length: 100 }, (_, index) =>
    syntheticReport(538011719, `2026-11-04 17:${String(3 + Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")} +0000 UTC`, 51.01659, 1.42598),
  ),
  /** 100 unique vessels followed by one extra report for the limit boundary. */
  limitBoundary101: Array.from({ length: 101 }, (_, index) =>
    syntheticReport(600000000 + index, "2026-11-04 17:03:46 +0000 UTC", 51.01659, 1.42598),
  ),
  replaceNameWithNull: [
    syntheticReport(538011719, "2026-01-01 12:00:00 +0000 UTC", 51.1, 1.6, { shipName: "SYNTHETIC NAME" }),
    syntheticReport(538011719, "2026-01-01 12:01:00 +0000 UTC", 51.2, 1.7, { shipName: null }),
  ],
} as const;
