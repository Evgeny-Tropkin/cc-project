import { NextResponse } from "next/server";
import { MAP_CONFIG } from "@/app/map-config";

export const runtime = "nodejs";

const AISSTREAM_URL = "wss://stream.aisstream.io/v0/stream";
const TIMEOUT_MS = 15_000;

const ERROR_MESSAGES = {
  no_api_key: "Ключ AISStream не настроен",
  connect_failed: "Не удалось подключиться к источнику",
  provider_error: "Источник вернул ошибку",
  disconnected: "Соединение с источником разорвано",
  timeout: "Не удалось получить сообщение за 15 секунд",
  internal: "Внутренняя ошибка сервера",
} as const;

type SnapshotErrorCode = keyof typeof ERROR_MESSAGES;

function errorResponse(code: SnapshotErrorCode, attemptedAt: string) {
  return NextResponse.json(
    {
      ok: false,
      attemptedAt,
      error: { code, message: ERROR_MESSAGES[code] },
    },
    { status: 502 },
  );
}

export async function GET(request: Request) {
  const attemptedAt = new Date().toISOString();
  const apiKey = process.env.AISSTREAM_API_KEY;

  if (!apiKey) {
    return errorResponse("no_api_key", attemptedAt);
  }

  return new Promise<NextResponse>((resolve) => {
    let socket: WebSocket | undefined;
    let settled = false;
    let subscribed = false;

    const cleanup = () => {
      clearTimeout(timeout);
      request.signal.removeEventListener("abort", onAbort);
      if (socket && socket.readyState < WebSocket.CLOSING) {
        socket.close();
      }
    };

    const finish = (response: NextResponse) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(response);
    };

    const onAbort = () => {
      // The client has gone away; stop the upstream request without retaining resources.
      if (settled) return;
      settled = true;
      cleanup();
    };

    const timeout = setTimeout(() => {
      finish(errorResponse(subscribed ? "timeout" : "connect_failed", attemptedAt));
    }, TIMEOUT_MS);

    request.signal.addEventListener("abort", onAbort, { once: true });

    try {
      socket = new WebSocket(AISSTREAM_URL);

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
          finish(errorResponse("connect_failed", attemptedAt));
        }
      });

      socket.addEventListener("message", (event) => {
        if (settled) return;
        let raw: unknown;
        try {
          raw = JSON.parse(String(event.data));
        } catch {
          finish(errorResponse("provider_error", attemptedAt));
          return;
        }
        finish(
          NextResponse.json({
            ok: true,
            raw,
            collectedAt: new Date().toISOString(),
          }),
        );
      });

      socket.addEventListener("error", () => {
        finish(errorResponse("connect_failed", attemptedAt));
      });

      socket.addEventListener("close", () => {
        if (!settled) {
          finish(errorResponse(subscribed ? "disconnected" : "connect_failed", attemptedAt));
        }
      });
    } catch {
      finish(errorResponse("connect_failed", attemptedAt));
    }
  });
}
