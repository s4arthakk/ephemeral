import { createHash, randomBytes } from "node:crypto";
import { nanoid } from "nanoid";
import { redis, roomKey, AUTH_SCRIPT } from "./redis";

/** A fresh seat. The server keeps only the hash of the secret. */
export function newSeat() {
  const secret = randomBytes(32).toString("base64url");
  return { memberId: nanoid(16), secret, secretHash: hashSecret(secret) };
}

export const hashSecret = (secret: string) =>
  createHash("sha256").update(secret).digest("hex");

export const isRoomId = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(v);

/**
 * Ids leave the Lua scripts as "id:..." because the Redis client JSON-parses
 * replies, which would turn an all-digit id into a number.
 */
export const readId = (v: string) => v.slice(3);

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    return {};
  }
}

export function readCredentials(body: Record<string, unknown>) {
  const { memberId, secret } = body;
  if (typeof memberId !== "string" || typeof secret !== "string") return null;
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(memberId) || secret.length > 64) return null;
  return { memberId, secretHash: hashSecret(secret) };
}

export type Auth =
  | { ok: false; status: 401 | 404; error: string }
  | {
      ok: true;
      memberId: string;
      isHost: boolean;
      hostId: string;
      seatsTaken: number;
      full: boolean;
    };

/** Every room action goes through this: does the caller really hold a seat? */
export async function authenticate(
  roomId: string,
  body: Record<string, unknown>
): Promise<Auth> {
  const denied = {
    ok: false,
    status: 401,
    error: "You don't have a seat in this chat.",
  } as const;
  const creds = readCredentials(body);
  if (!creds) return denied;

  const [result, isHost, count, status, hostId] = (await redis.eval(
    AUTH_SCRIPT,
    [roomKey(roomId)],
    [creds.memberId, creds.secretHash]
  )) as [string, number, number, string, string];

  if (result === "not_found") {
    return { ok: false, status: 404, error: "This chat has ended." };
  }
  if (result !== "ok") return denied;
  return {
    ok: true,
    memberId: creds.memberId,
    isHost: isHost === 1,
    hostId: readId(hostId),
    seatsTaken: count,
    full: status === "locked",
  };
}
