import { NextResponse } from "next/server";
import { ablyRest } from "@/lib/ably";
import { rateLimited } from "@/lib/ratelimit";
import { authenticate, isRoomId, readBody } from "@/lib/seats";
import { controlChannel, roomChannel } from "@/lib/rooms";

/**
 * Issues a short-lived Ably token, only to someone who holds a seat.
 *
 * Members can publish to the room channel but only listen to the control
 * channel. Neither grants history.
 */
export async function POST(req: Request) {
  const limited = await rateLimited(req, "member");
  if (limited) return limited;

  const body = await readBody(req);
  const { roomId } = body;
  if (!isRoomId(roomId)) {
    return NextResponse.json({ error: "Invalid room id" }, { status: 400 });
  }

  const auth = await authenticate(roomId, body);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const tokenRequest = await ablyRest().auth.createTokenRequest({
    clientId: auth.memberId,
    ttl: 60 * 60 * 1000, // 1 hour
    capability: {
      [roomChannel(roomId)]: ["publish", "subscribe", "presence"],
      [controlChannel(roomId)]: ["subscribe"],
    },
  });
  return NextResponse.json(tokenRequest);
}
