import { NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { redis, roomKey, memberField, ROOM_TTL_SECONDS } from "@/lib/redis";
import { rateLimited } from "@/lib/ratelimit";
import { newSeat, readBody } from "@/lib/seats";
import { MAX_PARTICIPANTS, MIN_PARTICIPANTS, type Seat } from "@/lib/rooms";

export async function POST(req: Request) {
  const limited = await rateLimited(req, "create");
  if (limited) return limited;

  const maxParticipants = Number((await readBody(req)).maxParticipants);
  if (
    !Number.isInteger(maxParticipants) ||
    maxParticipants < MIN_PARTICIPANTS ||
    maxParticipants > MAX_PARTICIPANTS
  ) {
    return NextResponse.json(
      {
        error: `Choose between ${MIN_PARTICIPANTS} and ${MAX_PARTICIPANTS} seats.`,
      },
      { status: 400 }
    );
  }

  const roomId = nanoid(12);
  const { memberId, secret, secretHash } = newSeat();

  // Metadata ONLY. No message content, no names, no encryption keys.
  await redis
    .multi()
    .hset(roomKey(roomId), {
      creatorClientId: memberId,
      maxParticipants,
      currentCount: 1, // the creator takes the first seat
      status: "open",
      createdAt: Date.now(),
      [memberField(memberId)]: secretHash,
    })
    .expire(roomKey(roomId), ROOM_TTL_SECONDS)
    .exec();

  const seat: Seat = {
    memberId,
    secret,
    hostId: memberId,
    maxParticipants,
    seatsTaken: 1,
  };
  return NextResponse.json({ roomId, seat });
}
