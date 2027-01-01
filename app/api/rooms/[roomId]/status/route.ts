import { NextResponse } from "next/server";
import { endRoom, isPresent } from "@/lib/ably";
import { redis, roomKey, HOST_MISSING_SCRIPT } from "@/lib/redis";
import { rateLimited } from "@/lib/ratelimit";
import { authenticate, isRoomId, readBody } from "@/lib/seats";
import { HOST_GRACE_MS, type RoomStatus } from "@/lib/rooms";

/**
 * Seat count for members, and the way a chat ends when its creator vanishes.
 *
 * A crashed browser can't tell anyone it crashed, so members report the creator
 * missing. The server checks that with Ably itself, and ends the chat only once
 * the creator has been gone for the whole grace period.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ roomId: string }> }
) {
  const limited = await rateLimited(req, "member");
  if (limited) return limited;

  const { roomId } = await params;
  if (!isRoomId(roomId)) {
    return NextResponse.json({ error: "Invalid room id" }, { status: 400 });
  }

  const body = await readBody(req);
  const auth = await authenticate(roomId, body);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let ended = false;
  if (auth.isHost || (body.hostMissing && (await isPresent(roomId, auth.hostId)))) {
    await redis.hdel(roomKey(roomId), "hostMissingSince");
  } else if (body.hostMissing) {
    const missingFor = (await redis.eval(
      HOST_MISSING_SCRIPT,
      [roomKey(roomId)],
      [String(Date.now())]
    )) as number;
    if (missingFor >= HOST_GRACE_MS) await endRoom(roomId);
    ended = missingFor < 0 || missingFor >= HOST_GRACE_MS;
  }

  const status: RoomStatus = {
    ended,
    seatsTaken: auth.seatsTaken,
    full: auth.full,
  };
  return NextResponse.json(status);
}
