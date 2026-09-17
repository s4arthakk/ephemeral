import { NextResponse } from "next/server";
import Ably from "ably";

export const runtime = "nodejs";

/**
 * Issues a short-lived, channel-scoped Ably token.
 * The root ABLY_API_KEY never leaves the server.
 *
 * The token is scoped to a single `room-{roomId}` channel with only
 * publish/subscribe/presence capabilities — no history, no persistence.
 */
export async function POST(req: Request) {
  let body: { roomId?: unknown; clientId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const roomId = typeof body.roomId === "string" ? body.roomId : "";
  const clientId = typeof body.clientId === "string" ? body.clientId : "";

  if (!roomId || roomId.length > 32 || !/^[A-Za-z0-9_-]+$/.test(roomId)) {
    return NextResponse.json({ error: "Invalid room id" }, { status: 400 });
  }
  if (!clientId || clientId.length > 64) {
    return NextResponse.json({ error: "clientId is required" }, { status: 400 });
  }

  const apiKey = process.env.ABLY_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Server misconfigured" },
      { status: 500 }
    );
  }

  const ably = new Ably.Rest({ key: apiKey });

  const tokenRequest = await ably.auth.createTokenRequest({
    clientId,
    ttl: 60 * 60 * 1000, // 1 hour
    capability: {
      // Scoped to this room's channel only. No history capability.
      [`room-${roomId}`]: ["publish", "subscribe", "presence"],
    },
  });

  return NextResponse.json(tokenRequest);
}
