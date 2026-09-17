import { NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { redis, roomKey, ROOM_TTL_SECONDS } from "@/lib/redis";
import { createLimiter, getClientIp } from "@/lib/ratelimit";

export const runtime = "nodejs";

const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 50;

export async function POST(req: Request) {
  // Per-IP rate limit
  const ip = getClientIp(req);
  const { success } = await createLimiter.limit(ip);
  if (!success) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      { status: 429 }
    );
  }

  let body: { maxParticipants?: unknown; creatorClientId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Server-side validation of maxParticipants (2–50)
  const maxParticipants = Number(body.maxParticipants);
  if (
    !Number.isInteger(maxParticipants) ||
    maxParticipants < MIN_PARTICIPANTS ||
    maxParticipants > MAX_PARTICIPANTS
  ) {
    return NextResponse.json(
      {
        error: `maxParticipants must be an integer between ${MIN_PARTICIPANTS} and ${MAX_PARTICIPANTS}`,
      },
      { status: 400 }
    );
  }

  const creatorClientId =
    typeof body.creatorClientId === "string" ? body.creatorClientId : "";
  if (!creatorClientId || creatorClientId.length > 64) {
    return NextResponse.json(
      { error: "creatorClientId is required" },
      { status: 400 }
    );
  }

  const roomId = nanoid(12);
  const key = roomKey(roomId);

  // Metadata ONLY. No message content, no names, no keys — ever.
  await redis.hset(key, {
    creatorClientId,
    maxParticipants,
    currentCount: 1, // creator counts as the first participant
    status: "open",
    createdAt: Date.now(),
  });
  await redis.expire(key, ROOM_TTL_SECONDS);

  return NextResponse.json({ roomId });
}
