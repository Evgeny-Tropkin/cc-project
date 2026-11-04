import WebSocket from "ws";
import { MAP_CONFIG } from "@/app/map-config";
import { positionReportToVessel } from "./transform";

export const AISSTREAM_URL = "wss://stream.aisstream.io/v0/stream";
export const SNAPSHOT_TIMEOUT_MS = 15_000;
export const SNAPSHOT_MAX_VESSELS = 100;

export type ReaderErrorCode = "connect_failed" | "provider_error" | "disconnected" | "internal";
export type SnapshotSuccess = {
  kind: "success";
  vessels: ReturnType<typeof positionReportToVessel>[];
  collectedAt: string;
  windowSeconds: 15;
  truncated: boolean;
  reason: "window_elapsed" | "limit_reached";
};
export type ReaderResult = SnapshotSuccess | { kind: "error"; code: ReaderErrorCode } | { kind: "cancelled" };

export type SnapshotSocket = Pick<WebSocket, "readyState" | "send" | "close" | "addEventListener">;
export interface ReaderDependencies {
  createSocket: (url: string) => SnapshotSocket;
  now: () => string;
  setTimer?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  onDiagnostic?: (diagnostic: ReaderDiagnostic) => void;
}
export type ReaderDiagnostic =
  | { event: "socket_created" | "socket_open" | "subscription_sent" | "confirmation_received" | "position_received" | "request_aborted" }
  | { event: "timeout"; stage: "before_open" | "awaiting_confirmation" | "collecting" }
  | { event: "socket_error"; stage: "before_open" | "after_open"; networkCode: string }
  | { event: "socket_closed"; stage: "before_open" | "after_open"; closeCode: number }
  | { event: "setup_failed" | "subscription_payload_failed" | "subscription_send_failed"; errorCode: string; errorName: string; failureKind: string; readyState: number }
  | { event: "provider_error_message" | "message_parse_failed" | "confirmation_rejected" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isProviderError(value: unknown): boolean {
  return isRecord(value) && (Object.hasOwn(value, "error") || value.type === "error");
}
function decodeMessage(data: unknown): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
  throw new TypeError("Unsupported AISStream frame data");
}
function createAisSocket(url: string): SnapshotSocket {
  return new WebSocket(url, { perMessageDeflate: true }) as unknown as SnapshotSocket;
}
const SAFE_NETWORK_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "ECONNABORTED", "CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT", "ERR_TLS_CERT_ALTNAME_INVALID"]);
function safeErrorCode(value: unknown): string {
  const code = isRecord(value) ? value.code : undefined;
  return typeof code === "string" && SAFE_NETWORK_CODES.has(code) ? code : "unknown";
}
function safeErrorName(value: unknown): string {
  if (!(value instanceof Error)) return "unknown";
  return ["Error", "TypeError", "RangeError"].includes(value.name) ? value.name : "unknown";
}
function safeFailureKind(value: unknown): string {
  if (!(value instanceof Error)) return "unknown";
  if (value.message.startsWith("WebSocket is not open:")) return "socket_not_open";
  if (value.message.includes("Cannot read properties of undefined") && value.message.includes("send")) return "sender_unavailable";
  return value.name === "TypeError" ? "type_error" : "other_error";
}

/** Collects a bounded AIS snapshot. Socket creation and the clock are injected dependencies. */
export function readAisSnapshot(apiKey: string, signal: AbortSignal, dependencies: ReaderDependencies): Promise<ReaderResult> {
  const { createSocket, now } = dependencies;
  const setTimer = dependencies.setTimer ?? setTimeout;
  const clearTimer = dependencies.clearTimer ?? clearTimeout;
  const diagnose = (event: ReaderDiagnostic) => { try { dependencies.onDiagnostic?.(event); } catch { /* diagnostics are isolated */ } };

  return new Promise((resolve) => {
    let socket: SnapshotSocket | undefined;
    let settled = false;
    let subscribed = false;
    let confirmationReceived = false;
    let opened = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const vessels = new Map<string, NonNullable<ReturnType<typeof positionReportToVessel>>>();

    const cleanup = () => {
      if (timer !== undefined) clearTimer(timer);
      signal.removeEventListener("abort", onAbort);
      try { socket?.close(); } catch { /* preserve result */ }
    };
    const finish = (result: ReaderResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const fail = (code: ReaderErrorCode) => finish({ kind: "error", code });
    const complete = (reason: SnapshotSuccess["reason"]) => finish({
      kind: "success", vessels: [...vessels.values()], collectedAt: now(), windowSeconds: 15,
      truncated: reason === "limit_reached", reason,
    });
    const onAbort = () => { diagnose({ event: "request_aborted" }); finish({ kind: "cancelled" }); };

    timer = setTimer(() => {
      diagnose({ event: "timeout", stage: !opened ? "before_open" : !confirmationReceived ? "awaiting_confirmation" : "collecting" });
      if (!subscribed || !confirmationReceived) fail("connect_failed");
      else complete("window_elapsed");
    }, SNAPSHOT_TIMEOUT_MS);
    if (signal.aborted) { onAbort(); return; }
    signal.addEventListener("abort", onAbort, { once: true });

    try {
      socket = createSocket(AISSTREAM_URL);
      diagnose({ event: "socket_created" });
      socket.addEventListener("open", () => {
        if (settled) return;
        opened = true;
        diagnose({ event: "socket_open" });
        let payload: string;
        try {
          payload = JSON.stringify({ APIKey: apiKey, BoundingBoxes: [MAP_CONFIG.bounds], FilterMessageTypes: ["PositionReport"] });
        } catch (error) {
          diagnose({ event: "subscription_payload_failed", errorCode: safeErrorCode(error), errorName: safeErrorName(error), failureKind: safeFailureKind(error), readyState: socket?.readyState ?? -1 });
          fail("connect_failed");
          return;
        }
        try {
          socket?.send(payload);
          subscribed = true;
          diagnose({ event: "subscription_sent" });
        } catch (error) {
          diagnose({ event: "subscription_send_failed", errorCode: safeErrorCode(error), errorName: safeErrorName(error), failureKind: safeFailureKind(error), readyState: socket?.readyState ?? -1 });
          fail("connect_failed");
        }
      });
      socket.addEventListener("message", (event) => {
        if (settled) return;
        try {
          const raw: unknown = JSON.parse(decodeMessage(event.data));
          if (isProviderError(raw)) { diagnose({ event: "provider_error_message" }); fail("provider_error"); return; }
          if (!isRecord(raw)) return;
          if (raw.MessageType === "SubscriptionConfirmation") {
            if (!isRecord(raw.Message) || raw.Message.CompressionEnabled !== true) { diagnose({ event: "confirmation_rejected" }); fail("provider_error"); return; }
            confirmationReceived = true;
            diagnose({ event: "confirmation_received" });
            return;
          }
          if (raw.MessageType !== "PositionReport") return;
          if (!confirmationReceived) { fail("provider_error"); return; }
          diagnose({ event: "position_received" });
          const vessel = positionReportToVessel(raw);
          if (!vessel) return;
          const previous = vessels.get(vessel.id);
          if (previous && Date.parse(vessel.timestamp) <= Date.parse(previous.timestamp)) return;
          vessels.set(vessel.id, vessel);
          if (vessels.size >= SNAPSHOT_MAX_VESSELS) complete("limit_reached");
        } catch {
          diagnose({ event: "message_parse_failed" });
          fail("provider_error");
        }
      });
      socket.addEventListener("error", (event) => {
        const stage = opened ? "after_open" : "before_open";
        diagnose({ event: "socket_error", stage, networkCode: safeErrorCode(event.error) });
        fail(subscribed ? "provider_error" : "connect_failed");
      });
      socket.addEventListener("close", (event) => {
        if (settled) return;
        const stage = opened ? "after_open" : "before_open";
        diagnose({ event: "socket_closed", stage, closeCode: typeof event.code === "number" ? event.code : 0 });
        fail(subscribed ? "disconnected" : "connect_failed");
      });
    } catch (error) {
      diagnose({ event: "setup_failed", errorCode: safeErrorCode(error), errorName: safeErrorName(error), failureKind: safeFailureKind(error), readyState: socket?.readyState ?? -1 });
      fail("connect_failed");
    }
  });
}

export const createSnapshotSocket = createAisSocket;
