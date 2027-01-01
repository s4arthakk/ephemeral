import Ably from "ably";
import { controlChannel, roomChannel } from "./rooms";
import { redis, roomKey } from "./redis";

// Server-only. The root ABLY_API_KEY never leaves the server.
let client: Ably.Rest | null = null;

export function ablyRest(): Ably.Rest {
  const key = process.env.ABLY_API_KEY;
  if (!key) throw new Error("ABLY_API_KEY is not set");
  return (client ??= new Ably.Rest({ key }));
}

export async function isPresent(roomId: string, memberId: string) {
  const page = await ablyRest()
    .channels.get(roomChannel(roomId))
    .presence.get({ clientId: memberId });
  return page.items.length > 0;
}

/**
 * Tells everyone first, then deletes the room. If the announcement fails this
 * throws with the room intact, so the caller can try again.
 */
export async function endRoom(roomId: string) {
  await ablyRest()
    .channels.get(controlChannel(roomId))
    .publish("session-closed", {});
  await redis.del(roomKey(roomId));
}
