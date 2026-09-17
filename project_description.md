# Project: Ephemeral E2E-Encrypted Chat Rooms

## Overview

Build a simple, secure, ephemeral text-chat web app. A user creates a chat
session, gets a shareable link, and others join via that link. All messages
are end-to-end encrypted in the browser. Nothing is ever persisted to any
database — when the session closes, the conversation is gone forever.

## Tech Stack

- **Framework:** Next.js (App Router, TypeScript), deployed on Vercel
- **Realtime messaging:** Ably (Pub/Sub channels + presence)
- **Room state store:** Upstash Redis (serverless, REST-based) — metadata only, never message content
- **Encryption:** Browser-native Web Crypto API (AES-GCM, 256-bit)
- **ID generation:** `nanoid`

## Core Requirements

1. Creator lands on `/`, enters a display name, sets a max participant count, and starts a session.
2. A unique shareable link is generated and shown to the creator.
3. Anyone who opens the link enters their name and joins the chat.
4. Once the room hits its max participant count, the link stops working for new joiners — **permanently**, even if existing participants later leave. The room does not "reopen" a slot.
5. Only plain text messages are supported. No file/image/attachment support anywhere in the UI or API.
6. All messages are end-to-end encrypted: the server and the realtime relay (Ably) must never see plaintext or the encryption key.
7. Participants can leave at any time without ending the session.
8. Only the session creator can close the session (or the session auto-closes if the creator leaves/disconnects).
9. When the session closes, all participants are immediately kicked to an "this chat has ended" screen, and no chat content is retrievable afterward from any store.
10. No message is ever written to a database, log, or file — not even temporarily.

## Encryption Design (must be preserved exactly)

- On room creation, the creator's browser generates a random AES-GCM 256-bit key using `crypto.subtle.generateKey`.
- The key is exported and placed in the **URL fragment** (e.g. `/room/{roomId}#key=BASE64KEY`), never as a query parameter and never sent in any request body.
- URL fragments are not transmitted to the server in HTTP requests by browsers — this is what keeps the key off the server entirely.
- Every client (creator and joiners) reads the key client-side only, and holds it in memory only (no localStorage/sessionStorage persistence of the key).
- Every outgoing message is encrypted client-side with a fresh random IV before being published to Ably. Payload published is `{ ciphertext, iv, senderName, timestamp }` — never plaintext.
- Every incoming message is decrypted client-side before being rendered.
- Server-side code (API routes) and Ably must never see plaintext message content or the encryption key at any point.

## Data Model (Upstash Redis) — metadata only, no message content

Key: `room:{roomId}`
```json
{
  "creatorClientId": "string",
  "maxParticipants": 5,
  "currentCount": 1,
  "status": "open",
  "createdAt": 1234567890
}
```
- `status` is one of `open`, `locked`, `closed`.
- `status` flips to `locked` (atomically, alongside the increment) the moment `currentCount` reaches `maxParticipants`. It never reverts to `open`.
- Apply a TTL (e.g. 12 hours) on the Redis key as a safety net for abandoned rooms.
- This key is the *only* thing ever stored server-side for a room. No message log, no chat history, anywhere.

## Routes

- `/` — landing page: name input, max-participants input, "Start secure chat" button
- `/room/[roomId]` — the chat UI; behavior is the same for creator and joiners except the creator also sees a "Close chat" button
- `POST /api/rooms/create` — creates room metadata in Redis, returns `roomId`
- `POST /api/rooms/[roomId]/join` — atomic capacity check + increment; rejects if `status !== "open"`
- `POST /api/rooms/[roomId]/leave` — decrements `currentCount`; does not change `status` back to `open`
- `POST /api/rooms/[roomId]/close` — creator-only (verify `creatorClientId`); sets `status: "closed"`, deletes the Redis key, and the client separately publishes a `session-closed` event on the Ably channel
- `POST /api/ably/token` — issues a short-lived, channel-scoped Ably token (never expose the root Ably API key to the browser)

## Realtime Channel Behavior (Ably)

- One Ably channel per room: `room-{roomId}`.
- Use Ably presence events for join/leave notifications and a live participant counter in the UI.
- Publish a `session-closed` event when the creator ends the chat or leaves; all clients subscribed to this event immediately clear local message state and redirect to an "ended" screen.
- Do not enable any Ably message persistence/history features for these channels — messages should only ever be relayed live, never stored by the provider either.

## Non-Functional Requirements

- Rate-limit `/api/rooms/create` and `/api/rooms/[roomId]/join` per IP to prevent abuse (Upstash Ratelimit package is fine).
- Validate `maxParticipants` server-side within a sane range (e.g. 2–50).
- No analytics, session replay, or logging tools should run on `/room/[roomId]`.
- No `console.log` of plaintext, keys, or full URLs (which contain the key fragment) anywhere in server code.
- Text-only input: no file upload UI, no drag-and-drop handlers, no clipboard image paste handling.

## Explicitly Out of Scope

- User accounts / authentication beyond display names
- Message history or persistence of any kind
- File, image, or media sharing
- Mobile apps (web-responsive only)