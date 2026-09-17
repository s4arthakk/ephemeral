Here's a build plan for Option A: Next.js on Vercel + Ably + Upstash Redis.

## 1. Project setup

- Next.js 14+ (App Router), TypeScript
- Dependencies: `ably` (client + server SDK), `@upstash/redis`, `nanoid` (room/user IDs)
- Env vars: `ABLY_API_KEY` (server-only), `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`

## 2. Data model (Redis, per room)

Key: `room:{roomId}`
```json
{
  "creatorClientId": "abc",
  "maxParticipants": 5,
  "currentCount": 1,
  "status": "open",      // "open" | "locked" | "closed"
  "createdAt": 1234567890
}
```
- TTL of e.g. 12 hours as a safety net for abandoned rooms.
- `status` becomes `"locked"` once `currentCount === maxParticipants`, and **never reverts to `"open"`** even if people leave — this is what gives you the one-way capacity behavior you described.
- No message content ever touches Redis. Redis only tracks room metadata.

## 3. Page/route structure

```
/                          → landing: enter name, set max participants, create room
/room/[roomId]             → chat room UI (works for both creator and joiners)
/api/rooms/create          → POST: creates room in Redis, returns roomId
/api/rooms/[roomId]/join   → POST: atomic capacity check + increment
/api/rooms/[roomId]/leave  → POST: decrement count
/api/rooms/[roomId]/close  → POST: creator-only, marks closed
/api/ably/token             → POST: issues short-lived Ably token per client
```

## 4. Flow: creating a room

1. User enters name + max participants on `/`.
2. Client calls `POST /api/rooms/create` → server generates `roomId` (nanoid), writes room metadata to Redis with `currentCount: 1`, `status: "open"`.
3. Server generates a random AES-GCM key **is never sent here** — actually, generate it client-side (see §7) right after room creation succeeds.
4. Client redirects to `/room/{roomId}#key={base64Key}&name={name}&role=creator`.
5. Client subscribes to Ably channel `room-{roomId}`, sends a "creator joined" presence event.
6. UI shows a shareable link (the full URL including the `#key=...` fragment) with a copy button.

## 5. Flow: joining via link

1. Joiner opens `/room/{roomId}#key=...`. Client reads `roomId` from the path and `key` from the fragment (never sent to server).
2. Joiner enters their display name.
3. Client calls `POST /api/rooms/{roomId}/join`.
4. Server runs an atomic Redis check-and-increment (Lua script or `WATCH`/transaction) verifying `status === "open"`. If capacity would be hit, it also flips `status` to `"locked"` in the same atomic op.
5. On success → client subscribes to the Ably channel, announces presence ("X joined").
6. On failure (`locked`/`closed`) → show "This chat is full" or "This chat has ended," no way to proceed.

## 6. Flow: messaging

1. Each client already holds the shared AES key (from the URL fragment) in memory only — never persisted, never sent anywhere.
2. On send: encrypt plaintext client-side (AES-GCM, random IV per message) → publish `{ciphertext, iv, senderName, timestamp}` to the Ably channel.
3. All subscribed clients receive the event, decrypt with their local key, render the message.
4. Nothing is written to any database. If Ably has message history/replay features enabled, **disable it** for this channel — you want zero persistence.

## 7. Key generation & distribution

- `crypto.subtle.generateKey({name: "AES-GCM", length: 256}, true, ["encrypt","decrypt"])` on the creator's browser.
- Export as raw bytes → base64 → embed in URL fragment.
- Every joiner's browser imports the key from the fragment via `crypto.subtle.importKey`.
- Fragment never leaves the browser in any HTTP request (Next.js routing, Ably subscribe calls, API calls — none should ever include `window.location.hash`).

## 8. Flow: leaving / closing

- **Participant leaves**: client sends Ably presence "leave" + calls `POST /api/rooms/{roomId}/leave` → decrements `currentCount` in Redis. `status` stays `"locked"` if it was already locked — does not reopen.
- **Creator leaves or clicks "End chat"**: client calls `POST /api/rooms/{roomId}/close` (server verifies caller is `creatorClientId`) → sets `status: "closed"`, deletes the Redis key (or lets TTL handle it), and publishes a `session-closed` event on the Ably channel.
- All clients listening for `session-closed` immediately clear their in-memory message state and redirect to a "This chat has ended" screen.

## 9. Ably auth

- Don't expose your root Ably API key to the browser. Use token authentication: `/api/ably/token` issues a capability-scoped token limited to the specific `room-{roomId}` channel, short TTL.

## 10. Security/privacy details to bake in

- Text-only enforced both client-side (input sanitized, no file drop handlers) and by simply never building file-upload UI.
- No `console.log` of plaintext or keys anywhere, including in server routes (server never sees either).
- No analytics/session replay tools on the chat page.
- Rate-limit `/api/rooms/create` and `/join` per IP (Upstash has a ratelimit package) to prevent abuse.
- Validate `maxParticipants` bounds server-side (e.g., 2–50) so it can't be abused for DoS.

## 11. Nice-to-haves (later)

- "Copy link" with the fragment auto-included, plus a QR code for mobile sharing.
- Typing indicators via Ably presence data (no persistence concerns there).
- Visual "N/M participants" counter, live via presence events.

Want me to scaffold the actual Next.js project next — file by file, starting with the room creation page and the Redis/Ably API routes?