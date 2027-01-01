import { NextResponse } from "next/server";
import { redis, roomKey, JOIN_SCRIPT } from "@/lib/redis";
import { rateLimited } from "@/lib/ratelimit";
import { isRoomId, newSeat, readId } from "@/lib/seats";
import type { Seat } from "@/lib/rooms";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ roomId: string }> }
) {
  const limited = await rateLimited(req, "join");
  if (limited) return limited;

  const { roomId } = await params;
  if (!isRoomId(roomId)) {
    return NextResponse.json({ error: "Invalid room id" }, { status: 400 });
  }

  const { memberId, secret, secretHash } = newSeat();
  const [status, seatsTaken, maxParticipants, hostId] = (await redis.eval(
    JOIN_SCRIPT,
    [roomKey(roomId)],
    [memberId, secretHash]
  )) as [string, number, number, string];

  if (status === "ok") {
    const seat: Seat = {
      memberId,
      secret,
      hostId: readId(hostId),
      maxParticipants,
      seatsTaken,
    };
    return NextResponse.json({ seat });
  }
  if (status === "locked") {
    return NextResponse.json({ reason: "full" }, { status: 403 });
  }
  return NextResponse.json({ reason: "ended" }, { status: 404 });
}
