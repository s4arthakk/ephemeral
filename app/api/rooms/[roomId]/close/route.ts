import { NextResponse } from "next/server";
import { endRoom } from "@/lib/ably";
import { rateLimited } from "@/lib/ratelimit";
import { authenticate, isRoomId, readBody } from "@/lib/seats";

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

  const auth = await authenticate(roomId, await readBody(req));
  if (!auth.ok) {
    // Already gone counts as closed.
    if (auth.status === 404) return NextResponse.json({ ok: true });
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!auth.isHost) {
    return NextResponse.json(
      { error: "Only the person who started the chat can end it." },
      { status: 403 }
    );
  }

  try {
    await endRoom(roomId);
  } catch {
    return NextResponse.json(
      { error: "The chat couldn't be ended. Try again." },
      { status: 502 }
    );
  }
  return NextResponse.json({ ok: true });
}
