import type { Vessel } from "./vessel";
import { normalizeVesselName } from "./vessel";

type DemoRoute = {
  id: string;
  name: string;
  speedKnots: number;
  route: [number, number][];
};

export const DEMO_ROUTES: DemoRoute[] = [
  {
    id: "demo-1",
    name: "Демо-судно 1",
    speedKnots: 12.4,
    route: [
      [51.0, 1.45],
      [51.015, 1.47],
      [51.03, 1.49],
      [51.045, 1.51],
      [51.06, 1.53],
      [51.075, 1.55],
      [51.09, 1.57],
      [51.105, 1.59],
      [51.12, 1.61],
      [51.135, 1.63],
    ],
  },
  {
    id: "demo-2",
    name: "Демо-судно 2",
    speedKnots: 8.6,
    route: [
      [50.86, 1.1],
      [50.88, 1.12],
      [50.9, 1.14],
      [50.92, 1.16],
      [50.94, 1.18],
      [50.96, 1.2],
      [50.98, 1.22],
      [51.0, 1.24],
      [51.02, 1.26],
      [51.04, 1.28],
    ],
  },
  {
    id: "demo-3",
    name: "Демо-судно 3",
    speedKnots: 15.2,
    route: [
      [51.18, 1.82],
      [51.16, 1.8],
      [51.14, 1.78],
      [51.12, 1.76],
      [51.1, 1.74],
      [51.08, 1.72],
      [51.06, 1.7],
      [51.04, 1.68],
      [51.02, 1.66],
      [51.0, 1.64],
    ],
  },
];

export const DEMO_VESSELS: Vessel[] = DEMO_ROUTES.map((demo) => {
  const [lat, lon] = demo.route[0];
  const [nextLat, nextLon] = demo.route[1];
  const courseDeg =
    (Math.atan2(nextLon - lon, nextLat - lat) * 180) / Math.PI;

  return {
    id: demo.id,
    name: normalizeVesselName(demo.name),
    lat,
    lon,
    speedKnots: demo.speedKnots,
    courseDeg: (courseDeg + 360) % 360,
    timestamp: new Date().toISOString(),
    source: "demo",
  };
});
