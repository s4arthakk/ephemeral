import { Redis } from "@upstash/redis";

// Server-only Redis client. Stores room METADATA ONLY, never message content,
// names or encryption keys.
export const redis = Redis.fromEnv();

export const roomKey = (roomId: string) => `room:${roomId}`;

/** Hash field holding the SHA-256 of a member's seat secret. */
export const memberField = (memberId: string) => `m:${memberId}`;

// Safety-net TTL for abandoned rooms (12 hours).
export const ROOM_TTL_SECONDS = 12 * 60 * 60;

/**
 * Atomic join: verifies status === "open", increments currentCount, stores the
 * new member's secret hash, and flips status to "locked" in the same operation
 * the moment capacity is reached. "locked" NEVER reverts to "open".
 *
 * ARGV: memberId, secretHash
 * Returns: { "ok" | "locked" | "not_found", count, max, hostId }
 */
export const JOIN_SCRIPT = `
local key = KEYS[1]
local status = redis.call("HGET", key, "status")
if status == false then
  return {"not_found", 0, 0, ""}
end
if status ~= "open" then
  return {status, 0, 0, ""}
end
local count = redis.call("HINCRBY", key, "currentCount", 1)
local max = tonumber(redis.call("HGET", key, "maxParticipants"))
redis.call("HSET", key, "m:" .. ARGV[1], ARGV[2])
if count >= max then
  redis.call("HSET", key, "status", "locked")
end
return {"ok", count, max, "id:" .. redis.call("HGET", key, "creatorClientId")}
`;

/**
 * Checks that the caller holds a seat.
 *
 * ARGV: memberId, secretHash
 * Returns: { "ok" | "forbidden" | "not_found", isHost, count, status, hostId }
 */
export const AUTH_SCRIPT = `
local key = KEYS[1]
if redis.call("EXISTS", key) == 0 then
  return {"not_found", 0, 0, "", ""}
end
if redis.call("HGET", key, "m:" .. ARGV[1]) ~= ARGV[2] then
  return {"forbidden", 0, 0, "", ""}
end
local host = redis.call("HGET", key, "creatorClientId")
return {
  "ok",
  host == ARGV[1] and 1 or 0,
  tonumber(redis.call("HGET", key, "currentCount")) or 0,
  redis.call("HGET", key, "status"),
  "id:" .. host
}
`;

/**
 * Atomic leave: gives up the caller's seat, once. Deliberately NEVER touches
 * status, so a locked room stays locked forever. The creator can't leave, only
 * close.
 *
 * ARGV: memberId, secretHash
 */
export const LEAVE_SCRIPT = `
local key = KEYS[1]
local field = "m:" .. ARGV[1]
if redis.call("HGET", key, field) ~= ARGV[2] then
  return 0
end
if redis.call("HGET", key, "creatorClientId") == ARGV[1] then
  return 0
end
redis.call("HDEL", key, field)
redis.call("HINCRBY", key, "currentCount", -1)
return 1
`;

/**
 * Records when the creator was first seen missing.
 *
 * ARGV: now (ms)
 * Returns: how long the creator has been missing (ms), or -1 if the room is gone
 */
export const HOST_MISSING_SCRIPT = `
local key = KEYS[1]
if redis.call("EXISTS", key) == 0 then
  return -1
end
redis.call("HSETNX", key, "hostMissingSince", ARGV[1])
return tonumber(ARGV[1]) - tonumber(redis.call("HGET", key, "hostMissingSince"))
`;
