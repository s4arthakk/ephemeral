import { NextResponse } from "next/server";
import { Ratelimit } from "@upstash/ratelimit";
import { redis } from "./redis";

const limiter = (name: string, perMinute: number) =>
  new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(perMinute, "1 m"),
    prefix: `rl:${name}`,
  });

const limiters = {
  create: limiter("create", 10),
  join: limiter("join", 30),
  // Routine traffic from people already in a room. Generous, because a whole
  // office can share one IP.
  member: limiter("member", 300),
};

function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

/** Returns a 429 response if the caller is over the limit, otherwise null. */
export async function rateLimited(req: Request, kind: keyof typeof limiters) {
  const { success } = await limiters[kind].limit(getClientIp(req));
  return success
    ? null
    : NextResponse.json(
        { error: "Too many attempts. Wait a minute and try again." },
        { status: 429 }
      );
}
