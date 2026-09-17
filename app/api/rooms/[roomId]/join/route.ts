import { NextResponse } from "next/server";
import { redis, roomKey, JOIN_SCRIPT } from "@/lib/redis";
import { joinLimiter, getClientIp } from "@/lib/ratelimit";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  { params }: { params: { roomId: string } }
) {
  const ip = getClientIp(req);
  const { success } = await joinLimiter.limit(ip);
  if (!success) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      { status: 429 }
    );
  }

  const { roomId } = params;
  if (!roomId || roomId.length > 32) {
    return NextResponse.json({ error: "Invalid room id" }, { status: 400 });
  }

  // Atomic check-and-increment. Flips status to "locked" in the same op
  // when capacity is reached; "locked" never reverts to "open".
  const result = (await redis.eval(
    JOIN_SCRIPT,
    [roomKey(roomId)],
    []
  )) as [string, number];

  const [status, currentCount] = result;

  switch (status) {
    case "ok":
      return NextResponse.json({ ok: true, currentCount });
    case "locked":
      return NextResponse.json(
        { error: "This chat is full.", reason: "locked" },
        { status: 403 }
      );
    case "closed":
      return NextResponse.json(
        { error: "This chat has ended.", reason: "closed" },
        { status: 410 }
      );
    case "not_found":
    default:
      return NextResponse.json(
        { error: "This chat does not exist or has ended.", reason: "not_found" },
        { status: 404 }
      );
  }
}
