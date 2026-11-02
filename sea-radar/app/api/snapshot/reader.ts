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

export interface ReaderDependencies {
  createSocket?: (url: string) => SnapshotSocket;
  now?: () => Date;
  setTimer?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}

function isProviderError(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const message = value as Record<string, unknown>;
  return Object.hasOwn(message, "error") || message.type === "error";
}

export function readFirstAisMessage(
  apiKey: string,
  signal: AbortSignal,
  dependencies: ReaderDependencies = {},
): Promise<ReaderResult> {
  const createSocket = dependencies.createSocket ?? ((url) => new WebSocket(url));
  const now = dependencies.now ?? (() => new Date());
  const setTimer = dependencies.setTimer ?? setTimeout;
  const clearTimer = dependencies.clearTimer ?? clearTimeout;

  return new Promise((resolve) => {
    let socket: SnapshotSocket | undefined;
    let settled = false;
    let subscribed = false;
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

    const onAbort = () => finish({ kind: "cancelled" });

    timer = setTimer(() => {
      if (!subscribed) {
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
      socket.addEventListener("open", () => {
        if (settled) return;
        try {
          socket?.send(
            JSON.stringify({
              APIKey: apiKey,
              BoundingBoxes: [MAP_CONFIG.bounds],
              FilterMessageTypes: ["PositionReport"],
            }),
          );
          subscribed = true;
        } catch {
          finish({ kind: "error", code: "connect_failed" });
        }
      });

      socket.addEventListener("message", (event) => {
        if (settled) return;
        try {
          const raw = JSON.parse(String(event.data)) as unknown;
          if (isProviderError(raw)) {
            finish({ kind: "error", code: "provider_error" });
            return;
          }
          finish({ kind: "received", raw, collectedAt: now().toISOString() });
        } catch {
          finish({ kind: "error", code: "provider_error" });
        }
      });

      socket.addEventListener("error", () => {
        finish({
          kind: "error",
          code: subscribed ? "provider_error" : "connect_failed",
        });
      });

      socket.addEventListener("close", () => {
        if (!settled) {
          finish({
            kind: "error",
            code: subscribed ? "disconnected" : "connect_failed",
          });
        }
      });
    } catch {
      finish({ kind: "error", code: "connect_failed" });
    }
  });
}
