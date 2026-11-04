import { expect, test } from "@playwright/test";
import {
  readFirstAisMessage,
  type SnapshotSocket,
} from "../app/api/snapshot/reader";

class FakeSocket extends EventTarget {
  readyState = 0;
  sent: string[] = [];
  closeCalls = 0;
  sendFailure?: Error;

  send(data: string) {
    if (this.sendFailure) throw this.sendFailure;
    this.sent.push(data);
  }

  close() {
    this.closeCalls += 1;
    this.readyState = 3;
  }

  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }

  receive(data: string) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  disconnect() {
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }

  fail(code: string, message: string) {
    const event = Object.assign(new Event("error"), { error: { code, message } });
    this.dispatchEvent(event);
  }
}

function setupReader() {
  const socket = new FakeSocket();
  let fireTimeout: (() => void) | undefined;
  const controller = new AbortController();
  const diagnostics: unknown[] = [];
  const promise = readFirstAisMessage("test-key", controller.signal, {
    createSocket: () => socket as unknown as SnapshotSocket,
    now: () => new Date("2026-01-02T03:04:05.000Z"),
    setTimer: (callback) => {
      fireTimeout = callback;
      return 1 as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: () => undefined,
    onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
  });
  return {
    socket,
    diagnostics,
    controller,
    promise,
    fireTimeout: () => {
      if (!fireTimeout) throw new Error("Reader timeout was not initialized");
      fireTimeout();
    },
  };
}

test("subscribes on open and returns the first message unchanged", async () => {
  const { socket, promise } = setupReader();
  socket.open();

  const subscription = JSON.parse(socket.sent[0]);
  expect(subscription.APIKey).toBe("test-key");
  expect(subscription.FilterMessageTypes).toEqual(["PositionReport"]);
  expect(subscription.BoundingBoxes).toHaveLength(1);

  socket.receive(JSON.stringify({
    MessageType: "SubscriptionConfirmation",
    Message: { CompressionEnabled: true },
  }));
  const message = {
    MessageType: "PositionReport",
    MetaData: { MMSI: "123456789" },
    Message: { PositionReport: {} },
  };
  socket.receive(Buffer.from(JSON.stringify(message), "utf8"));

  await expect(promise).resolves.toEqual({
    kind: "received",
    raw: message,
    collectedAt: "2026-01-02T03:04:05.000Z",
  });
  expect(socket.closeCalls).toBe(1);
});

test("returns raw null when the live subscribed socket has no message by the deadline", async () => {
  const { socket, promise, fireTimeout } = setupReader();
  socket.open();
  socket.receive(JSON.stringify({
    MessageType: "SubscriptionConfirmation",
    Message: { CompressionEnabled: true },
  }));
  fireTimeout();

  await expect(promise).resolves.toEqual({
    kind: "empty",
    raw: null,
    collectedAt: "2026-01-02T03:04:05.000Z",
  });
  expect(socket.closeCalls).toBe(1);
});

test("returns connect_failed when the connection never opens before the deadline", async () => {
  const { promise, fireTimeout } = setupReader();
  fireTimeout();
  await expect(promise).resolves.toEqual({ kind: "error", code: "connect_failed" });
});

test("reports safe socket state when sending the subscription throws", async () => {
  const { socket, promise, diagnostics } = setupReader();
  socket.sendFailure = new TypeError("private error detail");
  socket.open();

  await expect(promise).resolves.toEqual({ kind: "error", code: "connect_failed" });
  expect(diagnostics).toContainEqual({
    event: "subscription_send_failed",
    errorCode: "unknown",
    errorName: "TypeError",
    failureKind: "type_error",
    readyState: 1,
  });
  expect(JSON.stringify(diagnostics)).not.toContain("private error detail");
});

test("logs only a safe network code for an error before the socket opens", async () => {
  const { socket, promise, diagnostics } = setupReader();
  socket.fail("ENOTFOUND", "private detail must not be logged");

  await expect(promise).resolves.toEqual({ kind: "error", code: "connect_failed" });
  expect(diagnostics).toContainEqual({
    event: "socket_error",
    stage: "before_open",
    networkCode: "ENOTFOUND",
  });
  expect(JSON.stringify(diagnostics)).not.toContain("private detail");
});

test("does not return provider error messages as successful raw data", async () => {
  const { socket, promise } = setupReader();
  socket.open();
  socket.receive(JSON.stringify({ error: "private provider detail" }));
  await expect(promise).resolves.toEqual({ kind: "error", code: "provider_error" });
});

test("closes the socket and timer when the request is cancelled", async () => {
  const { socket, controller, promise } = setupReader();
  socket.open();
  controller.abort();
  await expect(promise).resolves.toEqual({ kind: "cancelled" });
  expect(socket.closeCalls).toBe(1);
});
