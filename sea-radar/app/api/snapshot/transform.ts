import type { Vessel } from "@/app/vessel";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseAisTimestamp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // AISStream timestamps may contain nanoseconds, which Date.parse cannot consume.
  const normalized = value.replace(
    /\.(\d+)(?=\s+[+-]\d{4}\s+UTC$)/,
    (_match, fraction: string) => `.${fraction.slice(0, 3).padEnd(3, "0")}`,
  ).replace(/\s+([+-]\d{2})(\d{2})\s+UTC$/, "$1:$2");
  const milliseconds = Date.parse(normalized);
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
}

function optionalNumber(value: unknown, min: number, max: number, maxExclusive = false): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < min || (maxExclusive ? value >= max : value > max)) return null;
  return value;
}

/** Convert one AISStream PositionReport payload to a displayable vessel. */
export function positionReportToVessel(value: unknown): Vessel | null {
  if (!isRecord(value) || !isRecord(value.MetaData) || !isRecord(value.Message)) return null;
  const metadata = value.MetaData;
  const positionReport = value.Message.PositionReport;
  if (!isRecord(positionReport)) return null;

  const rawId = metadata.MMSI;
  const id = typeof rawId === "string" || typeof rawId === "number" ? String(rawId).trim() : "";
  if (!id) return null;

  const timestamp = parseAisTimestamp(metadata.time_utc);
  if (!timestamp) return null;

  const lat = optionalNumber(positionReport.Latitude, -90, 90);
  const lon = optionalNumber(positionReport.Longitude, -180, 180);
  if (lat === null || lon === null) return null;

  const rawName = metadata.ShipName;
  const name = typeof rawName === "string" ? rawName.trim() || null : null;
  return {
    id,
    name,
    timestamp,
    lat,
    lon,
    speedKnots: optionalNumber(positionReport.Sog, 0, 102.2),
    courseDeg: optionalNumber(positionReport.Cog, 0, 360, true),
    source: "aisstream",
  };
}
