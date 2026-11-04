import { NextResponse } from "next/server";
import { createSnapshotSocket, readAisSnapshot, type ReaderErrorCode } from "./reader";

export const runtime = "nodejs";

const ERROR_MESSAGES: Record<ReaderErrorCode | "no_api_key", string> = {
  no_api_key: "Ключ AISStream не настроен",
  connect_failed: "Не удалось подключиться к источнику",
  provider_error: "Источник вернул ошибку",
  disconnected: "Соединение с источником разорвано",
  internal: "Внутренняя ошибка сервера",
};

function errorResponse(code: ReaderErrorCode | "no_api_key", attemptedAt: string) {
  // Log only the fixed, allowlisted error code. Never log provider payloads or credentials.
  console.warn("AISStream snapshot failed", { code });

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

  try {
    const result = await readAisSnapshot(apiKey, request.signal, {
      createSocket: createSnapshotSocket,
      now: () => new Date().toISOString(),
      onDiagnostic: (diagnostic) => {
        // Diagnostics contain only allowlisted stages/codes, never provider data or credentials.
        console.info("AISStream snapshot diagnostic", diagnostic);
      },
    });

    if (result.kind === "success") {
      return NextResponse.json({
        ok: true,
        vessels: result.vessels,
        collectedAt: result.collectedAt,
        windowSeconds: result.windowSeconds,
        count: result.vessels.length,
        truncated: result.truncated,
        reason: result.reason,
      });
    }

    if (result.kind === "cancelled") {
      return errorResponse("internal", attemptedAt);
    }

    return errorResponse(result.code, attemptedAt);
  } catch {
    return errorResponse("internal", attemptedAt);
  }
}
