import type { Vessel } from "./vessel";
import { normalizeVesselName } from "./vessel";

export const DEMO_VESSELS: Vessel[] = [
  {
    id: "demo-1",
    name: normalizeVesselName("Демо-судно 1"),
    lat: 51.0,
    lon: 1.45,
    speedKnots: 12.4,
    courseDeg: 135,
    timestamp: new Date().toISOString(),
    source: "demo",
  },
];
