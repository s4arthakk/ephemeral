import { NextResponse } from "next/server";
import { redis, roomKey, LEAVE_SCRIPT } from "@/lib/redis";

export const runtime = "nodejs";

export async function POST(
  _req: Request,
  { params }: { params: { roomId: string } }
) {
  const { roomId } = params;
  if (!roomId || roomId.length > 32) {
    return NextResponse.json({ error: "Invalid room id" }, { status: 400 });
  }

  // Decrements currentCount. NEVER changes a "locked" status back to "open".
  await redis.eval(LEAVE_SCRIPT, [roomKey(roomId)], []);

  return NextResponse.json({ ok: true });
}
