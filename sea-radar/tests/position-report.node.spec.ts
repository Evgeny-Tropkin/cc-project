import { expect, test } from "@playwright/test";
import { positionReportToVessel } from "../app/api/snapshot/transform";
import { positionReportCases } from "./fixtures/ais-test-data";

const { savedSample, synthetic } = positionReportCases;

test("converts the saved AIS sample to the expected vessel literals", () => {
  expect(positionReportToVessel(savedSample.raw)).toEqual({
    id: "538011719",
    name: "YASA NORTH SEA",
    timestamp: "2026-11-04T17:03:46.083Z",
    lat: 51.01658666666666,
    lon: 1.4259766666666667,
    speedKnots: 14.6,
    courseDeg: 216.2,
    source: "aisstream",
  });
});

test("maps missing and whitespace-only ship names to null", () => {
  expect(positionReportToVessel(synthetic.noShipName.raw)?.name).toBe(null);
  expect(positionReportToVessel(synthetic.whitespaceShipName.raw)?.name).toBe(null);
});

test("preserves zero speed and maps invalid or missing speeds to null", () => {
  expect(positionReportToVessel(synthetic.zeroSpeed.raw)?.speedKnots).toBe(0);
  expect(positionReportToVessel(synthetic.excessiveSpeed.raw)?.speedKnots).toBe(null);
  expect(positionReportToVessel(synthetic.negativeSpeed.raw)?.speedKnots).toBe(null);
  expect(positionReportToVessel(synthetic.missingSpeed.raw)?.speedKnots).toBe(null);
});

test("maps course 360 to null", () => {
  expect(positionReportToVessel(synthetic.course360.raw)?.courseDeg).toBe(null);
});

test("rejects out-of-range and non-numeric coordinates without producing a vessel at zero", () => {
  for (const input of [synthetic.latitude91, synthetic.longitude181, synthetic.outsideBounds, synthetic.stringLatitude]) {
    expect(positionReportToVessel(input.raw)).toBe(null);
  }
  expect(positionReportToVessel(synthetic.outsideBounds.raw)).not.toEqual(expect.objectContaining({ lat: 0, lon: 0 }));
});

test("rejects a missing or empty MMSI", () => {
  expect(positionReportToVessel(synthetic.missingMmsi.raw)).toBe(null);
  expect(positionReportToVessel(synthetic.emptyMmsi.raw)).toBe(null);
});

test("rejects an unparseable timestamp", () => {
  expect(positionReportToVessel(synthetic.invalidTimestamp.raw)).toBe(null);
});
