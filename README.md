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
- **Realtime relay:** [Ably](https://ably.com) Pub/Sub — only ciphertext is
  relayed, no persistence/history enabled.
- **Room metadata:** [Upstash Redis](https://upstash.com) stores room
  metadata only (`status`, participant count, creator id) with a 12-hour TTL
  safety net. Never message content.
- **One-way capacity:** once a room hits its max participant count it is
  `locked` permanently — the link never reopens for new joiners, even if
  people leave.
- **Creator-controlled lifecycle:** only the creator can close the session
  (it also auto-closes when the creator leaves). On close, every client
  wipes its in-memory messages and is redirected to an "ended" screen.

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
| `/room/[roomId]` | Chat UI (creator sees a "Close chat" button) |
| `/ended` | Shown after a session closes |
| `POST /api/rooms/create` | Creates room metadata in Redis |
| `POST /api/rooms/[roomId]/join` | Atomic capacity check + increment (locks at capacity, permanently) |
| `POST /api/rooms/[roomId]/leave` | Decrements count; never reopens a locked room |
| `POST /api/rooms/[roomId]/close` | Creator-only; deletes the Redis key |
| `POST /api/ably/token` | Issues a short-lived, channel-scoped Ably token |

## Security properties

- Encryption key: URL fragment only, in-memory only, never persisted or logged
- Server & Ably see ciphertext only — never plaintext, never the key
- Text-only: no file/image/attachment support anywhere
- Per-IP rate limiting on create/join
- `maxParticipants` validated server-side (2–50)
- No analytics or logging on chat pages
