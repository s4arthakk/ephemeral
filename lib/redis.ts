import { Redis } from "@upstash/redis";

// Server-only Redis client. Stores room METADATA ONLY — never message content.
export const redis = Redis.fromEnv();

export const roomKey = (roomId: string) => `room:${roomId}`;

// Safety-net TTL for abandoned rooms (12 hours).
export const ROOM_TTL_SECONDS = 12 * 60 * 60;

/**
 * Atomic join: verifies status === "open", increments currentCount, and —
 * in the same atomic operation — flips status to "locked" the moment
 * capacity is reached. "locked" NEVER reverts to "open".
 *
 * Returns: { "ok" | "locked" | "closed" | "not_found", currentCount }
 */
export const JOIN_SCRIPT = `
local key = KEYS[1]
if redis.call("EXISTS", key) == 0 then
  return {"not_found", 0}
end
local status = redis.call("HGET", key, "status")
if status ~= "open" then
  return {status, tonumber(redis.call("HGET", key, "currentCount")) or 0}
end
local count = redis.call("HINCRBY", key, "currentCount", 1)
local max = tonumber(redis.call("HGET", key, "maxParticipants"))
if count >= max then
  redis.call("HSET", key, "status", "locked")
end
return {"ok", count}
`;

/**
 * Atomic leave: decrements currentCount (floored at 0).
 * Deliberately NEVER touches status — a locked room stays locked forever.
 */
export const LEAVE_SCRIPT = `
local key = KEYS[1]
if redis.call("EXISTS", key) == 0 then
  return 0
end
local count = redis.call("HINCRBY", key, "currentCount", -1)
if count < 0 then
  redis.call("HSET", key, "currentCount", 0)
end
return 1
`;

/**
 * Atomic close: verifies the caller is the room creator, then deletes the
 * key entirely. After this, nothing about the room exists server-side.
 *
 * Returns: "ok" | "forbidden" | "not_found"
 */
export const CLOSE_SCRIPT = `
local key = KEYS[1]
local creator = redis.call("HGET", key, "creatorClientId")
if creator == false then
  return "not_found"
end
if creator ~= ARGV[1] then
  return "forbidden"
end
redis.call("DEL", key)
return "ok"
`;
