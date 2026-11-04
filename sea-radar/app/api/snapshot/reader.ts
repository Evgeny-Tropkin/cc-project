import WebSocket from "ws";
import { MAP_CONFIG } from "@/app/map-config";

export const AISSTREAM_URL = "wss://stream.aisstream.io/v0/stream";
export const SNAPSHOT_TIMEOUT_MS = 15_000;

export type ReaderErrorCode =
  | "connect_failed"
  | "provider_error"
  | "disconnected"
  | "internal";

export type ReaderResult =
  | { kind: "received"; raw: unknown; collectedAt: string }
  | { kind: "empty"; raw: null; collectedAt: string }
  | { kind: "error"; code: ReaderErrorCode }
  | { kind: "cancelled" };

export type SnapshotSocket = Pick<
  WebSocket,
  "readyState" | "send" | "close" | "addEventListener"
>;

export type ReaderDiagnostic =
  | { event: "socket_created" | "socket_open" | "subscription_sent" | "confirmation_received" | "position_received" | "request_aborted" }
  | { event: "timeout"; stage: "before_open" | "awaiting_confirmation" | "awaiting_position" }
  | { event: "socket_error"; stage: "before_open" | "after_open"; networkCode: string }
  | { event: "socket_closed"; stage: "before_open" | "after_open"; closeCode: number }
  | { event: "setup_failed" | "subscription_payload_failed" | "subscription_send_failed"; errorCode: string; errorName: string; failureKind: string; readyState: number }
  | { event: "provider_error_message" | "message_parse_failed" | "confirmation_rejected" };

export interface ReaderDependencies {
  createSocket?: (url: string) => SnapshotSocket;
  now?: () => Date;
  setTimer?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  onDiagnostic?: (diagnostic: ReaderDiagnostic) => void;
}

function isProviderError(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const message = value as Record<string, unknown>;
  return Object.hasOwn(message, "error") || message.type === "error";
}

function decodeMessage(data: unknown): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
  }
  throw new TypeError("Unsupported AISStream frame data");
}

function createAisSocket(url: string): SnapshotSocket {
  return new WebSocket(url, { perMessageDeflate: true }) as unknown as SnapshotSocket;
}

const SAFE_NETWORK_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ECONNABORTED",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

function safeErrorCode(value: unknown): string {
  if (!value || typeof value !== "object") return "unknown";
  const code = (value as { code?: unknown }).code;
  return typeof code === "string" && SAFE_NETWORK_CODES.has(code) ? code : "unknown";
}

function safeErrorName(value: unknown): string {
  if (!(value instanceof Error)) return "unknown";
  return value.name === "Error" || value.name === "TypeError" || value.name === "RangeError"
    ? value.name
    : "unknown";
}

function safeFailureKind(value: unknown): string {
  if (!(value instanceof Error)) return "unknown";
  if (value.message.startsWith("WebSocket is not open:")) return "socket_not_open";
  if (value.message.includes("Cannot read properties of undefined") && value.message.includes("send")) {
    return "sender_unavailable";
  }
  if (value.name === "TypeError") return "type_error";
  return "other_error";
}

export function readFirstAisMessage(
  apiKey: string,
  signal: AbortSignal,
  dependencies: ReaderDependencies = {},
): Promise<ReaderResult> {
  const createSocket = dependencies.createSocket ?? createAisSocket;
  const now = dependencies.now ?? (() => new Date());
  const setTimer = dependencies.setTimer ?? setTimeout;
  const clearTimer = dependencies.clearTimer ?? clearTimeout;
  const diagnose = (diagnostic: ReaderDiagnostic) => {
    try {
      dependencies.onDiagnostic?.(diagnostic);
    } catch {
      // Diagnostics must not affect stream handling.
    }
  };

  return new Promise((resolve) => {
    let socket: SnapshotSocket | undefined;
    let settled = false;
    let subscribed = false;
    let confirmationReceived = false;
    let opened = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timer !== undefined) clearTimer(timer);
      signal.removeEventListener("abort", onAbort);
      try {
        socket?.close();
      } catch {
        // Cleanup must not replace the result that already ended the request.
      }
    };

    const finish = (result: ReaderResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onAbort = () => {
      diagnose({ event: "request_aborted" });
      finish({ kind: "cancelled" });
    };

    timer = setTimer(() => {
      diagnose({
        event: "timeout",
        stage: !opened ? "before_open" : !confirmationReceived ? "awaiting_confirmation" : "awaiting_position",
      });
      if (!subscribed || !confirmationReceived) {
        finish({ kind: "error", code: "connect_failed" });
        return;
      }
      finish({ kind: "empty", raw: null, collectedAt: now().toISOString() });
    }, SNAPSHOT_TIMEOUT_MS);

    if (signal.aborted) {
      onAbort();
      return;
    }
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
          payload = JSON.stringify({
            APIKey: apiKey,
            BoundingBoxes: [MAP_CONFIG.bounds],
            FilterMessageTypes: ["PositionReport"],
          });
        } catch (error) {
          diagnose({
            event: "subscription_payload_failed",
            errorCode: safeErrorCode(error),
            errorName: safeErrorName(error),
            failureKind: safeFailureKind(error),
            readyState: socket?.readyState ?? -1,
          });
          finish({ kind: "error", code: "connect_failed" });
          return;
        }

        try {
          socket?.send(payload);
          subscribed = true;
          diagnose({ event: "subscription_sent" });
        } catch (error) {
          diagnose({
            event: "subscription_send_failed",
            errorCode: safeErrorCode(error),
            errorName: safeErrorName(error),
            failureKind: safeFailureKind(error),
            readyState: socket?.readyState ?? -1,
          });
          finish({ kind: "error", code: "connect_failed" });
        }
      });

      socket.addEventListener("message", (event) => {
        if (settled) return;
        try {
          const raw = JSON.parse(decodeMessage(event.data)) as unknown;
          if (isProviderError(raw)) {
            diagnose({ event: "provider_error_message" });
            finish({ kind: "error", code: "provider_error" });
            return;
          }
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
          const message = raw as Record<string, unknown>;
          if (message.MessageType === "SubscriptionConfirmation") {
            const details = message.Message;
            if (
              !details ||
              typeof details !== "object" ||
              (details as Record<string, unknown>).CompressionEnabled !== true
            ) {
              diagnose({ event: "confirmation_rejected" });
              finish({ kind: "error", code: "provider_error" });
              return;
            }
            confirmationReceived = true;
            diagnose({ event: "confirmation_received" });
            return;
          }
          if (message.MessageType !== "PositionReport") return;
          if (!confirmationReceived) {
            finish({ kind: "error", code: "provider_error" });
            return;
          }
          diagnose({ event: "position_received" });
          finish({ kind: "received", raw, collectedAt: now().toISOString() });
        } catch {
          diagnose({ event: "message_parse_failed" });
          finish({ kind: "error", code: "provider_error" });
        }
      });

      socket.addEventListener("error", (event) => {
        const stage = opened ? "after_open" : "before_open";
        const error = event.error;
        diagnose({ event: "socket_error", stage, networkCode: safeErrorCode(error) });
        finish({
          kind: "error",
          code: subscribed ? "provider_error" : "connect_failed",
        });
      });

      socket.addEventListener("close", (event) => {
        if (!settled) {
          const stage = opened ? "after_open" : "before_open";
          const closeCode = typeof event.code === "number" ? event.code : 0;
          diagnose({ event: "socket_closed", stage, closeCode });
          finish({
            kind: "error",
            code: subscribed ? "disconnected" : "connect_failed",
          });
        }
      });
    } catch (error) {
      diagnose({
        event: "setup_failed",
        errorCode: safeErrorCode(error),
        errorName: safeErrorName(error),
        failureKind: safeFailureKind(error),
        readyState: socket?.readyState ?? -1,
      });
      finish({ kind: "error", code: "connect_failed" });
    }
  });
}
