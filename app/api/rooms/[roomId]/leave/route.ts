import { NextResponse } from "next/server";
import { redis, roomKey, LEAVE_SCRIPT } from "@/lib/redis";
import { rateLimited } from "@/lib/ratelimit";
import { isRoomId, readBody, readCredentials } from "@/lib/seats";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ roomId: string }> }
) {
  const limited = await rateLimited(req, "member");
  if (limited) return limited;

  const { roomId } = await params;
  const creds = readCredentials(await readBody(req));
  if (!isRoomId(roomId) || !creds) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  await redis.eval(
    LEAVE_SCRIPT,
    [roomKey(roomId)],
    [creds.memberId, creds.secretHash]
  );
  return NextResponse.json({ ok: true });
}
