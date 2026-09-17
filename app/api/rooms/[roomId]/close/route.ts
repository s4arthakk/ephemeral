import { NextResponse } from "next/server";
import { redis, roomKey, CLOSE_SCRIPT } from "@/lib/redis";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  { params }: { params: { roomId: string } }
) {
  const { roomId } = params;
  if (!roomId || roomId.length > 32) {
    return NextResponse.json({ error: "Invalid room id" }, { status: 400 });
  }

  let body: { clientId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const clientId = typeof body.clientId === "string" ? body.clientId : "";
  if (!clientId) {
    return NextResponse.json({ error: "clientId is required" }, { status: 400 });
  }

  // Creator-only close: verifies creatorClientId, then deletes the Redis key.
  // The client publishes the `session-closed` Ably event separately.
  const result = (await redis.eval(
    CLOSE_SCRIPT,
    [roomKey(roomId)],
    [clientId]
  )) as string;

  switch (result) {
    case "ok":
      return NextResponse.json({ ok: true });
    case "forbidden":
      return NextResponse.json(
        { error: "Only the session creator can close the chat." },
        { status: 403 }
      );
    case "not_found":
    default:
      // Already gone — treat as closed.
      return NextResponse.json({ ok: true });
  }
}
