# Ephemeral — E2E-Encrypted Chat Rooms

Ephemeral, end-to-end encrypted text chat. Create a room, share the link,
chat — and when the session closes, the conversation is gone forever.
No message is ever written to any database, log, or file.

## How it works

- **E2E encryption:** an AES-GCM 256-bit key is generated in the creator's
  browser (Web Crypto API) and shared via the **URL fragment**
  (`/room/{id}#key=...`). Browsers never send fragments to servers, so the
  key never leaves the participants' browsers. Every message is encrypted
  with a fresh random IV before it's published.
- **Realtime relay:** [Ably](https://ably.com) Pub/Sub. Message text is relayed
  as ciphertext only, with no persistence/history enabled. Display names are
  *not* encrypted, so Ably can see them.
- **Room metadata:** [Upstash Redis](https://upstash.com) stores room
  metadata only (`status`, participant count, member ids and hashes of their
  seat secrets) with a 12-hour TTL safety net. Never messages or names.
- **Seats:** creating or joining a room returns a seat secret. Every later
  request (Ably token, status, leave, close) needs it, so knowing the link or
  someone's public id isn't enough. It sits in `sessionStorage`, so a refresh
  returns to the same seat. The encryption key is never stored there.
- **One-way capacity:** once a room hits its max participant count it is
  `locked` permanently — the link never reopens for new joiners, even if
  people leave.
- **Creator-controlled lifecycle:** only the creator can end the chat. It also
  ends by itself once the creator has been disconnected for about a minute, as
  long as someone else is still in the room to report it (otherwise the TTL
  cleans up). The server announces the end on a channel that browsers can only
  listen to, so it can't be forged. Every client then wipes its messages and
  shows the "ended" screen.

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.local.example` to `.env.local` and fill in:

   - `ABLY_API_KEY` — from your Ably app (server-only; the browser only ever
     receives short-lived, channel-scoped tokens)
   - `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` — from your
     Upstash Redis database

3. Run the dev server:

   ```bash
   npm run dev
   ```

4. Deploy to Vercel with the same three environment variables.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Landing: name + max participants → create room |
| `/room/[roomId]` | Chat UI (creator sees "End chat", guests see "Leave") |
| `/ended` | Shown after a session closes |
| `POST /api/rooms/create` | Creates room metadata in Redis, returns the creator's seat |
| `POST /api/rooms/[roomId]/join` | Atomic capacity check + increment (locks at capacity, permanently), returns a seat |
| `POST /api/rooms/[roomId]/status` | Members only; seat count, and ends the chat if the creator is gone |
| `POST /api/rooms/[roomId]/leave` | Members only; gives up the seat, never reopens a locked room |
| `POST /api/rooms/[roomId]/close` | Creator only; announces the end and deletes the Redis key |
| `POST /api/ably/token` | Members only; issues a short-lived, channel-scoped Ably token |

## Security properties

- Encryption key: URL fragment and memory only, never sent, stored by the app or
  logged. The link, key included, does stay in the browser's own history.
- Server & Ably see message ciphertext only, never plaintext or the key
- Text-only: no file/image/attachment support anywhere
- Per-IP rate limiting on every API route
- `maxParticipants` validated server-side (2–50)
- No analytics or logging on chat pages
