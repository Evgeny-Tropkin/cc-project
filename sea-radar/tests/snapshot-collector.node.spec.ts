import { expect, test } from "@playwright/test";
import { readAisSnapshot, type SnapshotSocket } from "../app/api/snapshot/reader";
import { collectorCases, syntheticReport } from "./fixtures/ais-test-data";

const COLLECTED_AT = "2026-01-02T03:04:05.000Z";

class FakeSocket extends EventTarget {
  readyState = 0;
  sent: string[] = [];
  closeCalls = 0;

  send(data: string) { this.sent.push(data); }
  close() { this.closeCalls += 1; this.readyState = 3; }
  open() { this.readyState = 1; this.dispatchEvent(new Event("open")); }
  message(value: unknown) { this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(value) })); }
  fail() { this.dispatchEvent(Object.assign(new Event("error"), { error: { code: "ECONNRESET" } })); }
  disconnect() { this.readyState = 3; this.dispatchEvent(new Event("close")); }
}

function fixture() {
  const socket = new FakeSocket();
  let timeout: (() => void) | undefined;
  let timerCleared = false;
  let now = COLLECTED_AT;
  const controller = new AbortController();
  const promise = readAisSnapshot("test-only-key", controller.signal, {
    createSocket: () => socket as unknown as SnapshotSocket,
    now: () => now,
    setTimer: (callback) => {
      timeout = callback;
      return 1 as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: () => { timerCleared = true; },
  });
  const confirm = () => socket.message({ MessageType: "SubscriptionConfirmation", Message: { CompressionEnabled: true } });
  const sendReport = (report: unknown) => socket.message(report);
  const expire = () => {
    if (!timeout) throw new Error("No collection timer was registered");
    timeout();
  };
  const resourcesClosed = () => ({ socketClosed: socket.closeCalls > 0, timerCleared });
  return { socket, controller, promise, confirm, sendReport, expire, resourcesClosed, setNow: (value: string) => { now = value; } };
}

function reportsToSocket(f: ReturnType<typeof fixture>, reports: readonly unknown[]) {
  f.socket.open();
  f.confirm();
  for (const report of reports) f.sendReport(report);
}

test("deduplicates duplicate reports for the same vessel", async () => {
  const f = fixture();
  reportsToSocket(f, collectorCases.duplicateSameReport.map((message) => message.raw));
  f.expire();
  const result = await f.promise;
  expect(result.kind).toBe("success");
  if (result.kind !== "success") throw new Error("Expected successful snapshot");
  expect(result.vessels).toHaveLength(1);
  expect(result.vessels[0]?.id).toBe("538011719");
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("keeps the newer report when an older one arrives later", async () => {
  const f = fixture();
  reportsToSocket(f, collectorCases.newerThenOlder.map((message) => message.raw));
  f.expire();
  const result = await f.promise;
  expect(result.kind).toBe("success");
  if (result.kind !== "success") throw new Error("Expected successful snapshot");
  expect(result.vessels[0]).toMatchObject({ id: "538011719", timestamp: "2026-01-01T12:01:00.000Z", lat: 51.2, lon: 1.7 });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("keeps the first report when timestamps tie", async () => {
  const f = fixture();
  reportsToSocket(f, collectorCases.equalTimestampDifferentPositions.map((message) => message.raw));
  f.expire();
  const result = await f.promise;
  expect(result.kind).toBe("success");
  if (result.kind !== "success") throw new Error("Expected successful snapshot");
  expect(result.vessels[0]).toMatchObject({ lat: 51.1, lon: 1.6 });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("stops at 100 unique vessels and excludes the 101st", async () => {
  const f = fixture();
  reportsToSocket(f, collectorCases.limitBoundary101.slice(0, 100).map((message) => message.raw));
  const result = await f.promise;
  expect(result).toMatchObject({ kind: "success", reason: "limit_reached", truncated: true, collectedAt: COLLECTED_AT });
  if (result.kind !== "success") throw new Error("Expected successful snapshot");
  expect(result.vessels).toHaveLength(100);
  expect(result.vessels.some((vessel) => vessel?.id === "600000100")).toBe(false);
  f.sendReport(collectorCases.limitBoundary101[100]?.raw);
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("does not stop early when 100 reports belong to one vessel", async () => {
  const f = fixture();
  reportsToSocket(f, collectorCases.repeatedVessel100Reports.map((message) => message.raw));
  expect(f.resourcesClosed()).toEqual({ socketClosed: false, timerCleared: false });
  f.expire();
  const result = await f.promise;
  expect(result).toMatchObject({ kind: "success", reason: "window_elapsed", truncated: false });
  if (result.kind !== "success") throw new Error("Expected successful snapshot");
  expect(result.vessels).toHaveLength(1);
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("returns a successful empty snapshot when the open connection's window elapses", async () => {
  const f = fixture();
  f.socket.open();
  f.confirm();
  f.expire();
  await expect(f.promise).resolves.toMatchObject({ kind: "success", vessels: [], collectedAt: COLLECTED_AT, windowSeconds: 15, reason: "window_elapsed", truncated: false });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("returns connect_failed when the socket does not open before the deadline", async () => {
  const f = fixture();
  f.expire();
  await expect(f.promise).resolves.toEqual({ kind: "error", code: "connect_failed" });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("returns connect_failed immediately for a socket error before open", async () => {
  const f = fixture();
  f.socket.fail();
  await expect(f.promise).resolves.toEqual({ kind: "error", code: "connect_failed" });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("does not return three accepted reports as success after a provider error", async () => {
  const f = fixture();
  reportsToSocket(f, [1, 2, 3].map((n) => syntheticReport(538011719 + n, "2026-01-01 12:00:00 +0000 UTC", 51.1, 1.6).raw));
  f.sendReport({ error: "synthetic provider error" });
  await expect(f.promise).resolves.toEqual({ kind: "error", code: "provider_error" });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("does not return three accepted reports as success after disconnection", async () => {
  const f = fixture();
  reportsToSocket(f, [1, 2, 3].map((n) => syntheticReport(538011719 + n, "2026-01-01 12:00:00 +0000 UTC", 51.1, 1.6).raw));
  f.socket.disconnect();
  await expect(f.promise).resolves.toEqual({ kind: "error", code: "disconnected" });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("keeps the limit success if an error arrives after completion", async () => {
  const f = fixture();
  reportsToSocket(f, collectorCases.limitBoundary101.slice(0, 100).map((message) => message.raw));
  const result = await f.promise;
  f.sendReport({ error: "synthetic late provider error" });
  expect(result).toMatchObject({ kind: "success", reason: "limit_reached", truncated: true });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("cancels before the window ends and closes the socket and timer", async () => {
  const f = fixture();
  f.socket.open();
  f.confirm();
  f.controller.abort();
  await expect(f.promise).resolves.toEqual({ kind: "cancelled" });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("replaces a vessel as a whole when its newer report has a null name", async () => {
  const f = fixture();
  reportsToSocket(f, collectorCases.replaceNameWithNull.map((message) => message.raw));
  f.expire();
  const result = await f.promise;
  expect(result.kind).toBe("success");
  if (result.kind !== "success") throw new Error("Expected successful snapshot");
  expect(result.vessels[0]).toMatchObject({ id: "538011719", name: null, timestamp: "2026-01-01T12:01:00.000Z", lat: 51.2, lon: 1.7 });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});

test("sets collectedAt to the injected clock value at completion", async () => {
  const f = fixture();
  f.socket.open();
  f.confirm();
  f.setNow("2026-02-03T04:05:06.000Z");
  f.expire();
  await expect(f.promise).resolves.toMatchObject({ kind: "success", collectedAt: "2026-02-03T04:05:06.000Z" });
  expect(f.resourcesClosed()).toEqual({ socketClosed: true, timerCleared: true });
});
