# Ephemeral

A chat room that wipes clean. Open a room, send the link to a few people, and
talk. When the chat ends, it disappears from everyone's screen, and there is no
saved copy to go back to.

- **Private:** messages are end-to-end encrypted in the browser.
- **Nothing saved:** no message is ever written to a database, log or file.
- **Limited seats:** you choose 2 to 50. Once every seat is taken, the link
  stops working for good, even if someone leaves.
- **No accounts:** just a name and a link.

To run it yourself, see [Getting started](GETTING_STARTED.md).

## How it works

Built with Next.js 16 and React 19, [Ably](https://ably.com) for realtime
messaging, and [Upstash Redis](https://upstash.com) for room metadata.

### Encryption

The creator's browser generates an AES-GCM 256-bit key with the Web Crypto API.
The key travels in the part of the link after the `#`
(`/room/{roomId}#key=...`), which browsers never send to a server. Each message
is encrypted with a fresh random IV before it leaves the browser.

Every message is published as
`{ ciphertext, iv, senderName, timestamp, senderId }`. `senderId` is a random
per-tab id that lets a browser skip its own echoes.

### Seats

Creating or joining a room gives the browser a seat: a public `memberId` and a
private `secret`. Every later request for the room needs both, so knowing the
link or someone's id isn't enough to act as them. The server keeps only a hash
of the secret.

The seat and display name sit in `sessionStorage`, so a refresh returns you to
the same seat. Closing the tab keeps the seat too. Only "Leave" gives it up.

### How a chat ends

- **The creator ends it.** The server announces the end, then deletes the room.
- **The creator disappears.** The other browsers report it, the server confirms
  with Ably, and the chat ends after 60 seconds unless the creator returns. A
  quick refresh doesn't end anything.
- **Nobody is left to report it.** The room's data expires within 12 hours of
  being created.

When a chat ends, every connected browser drops the key, wipes its messages and
shows the "ended" screen.

### Connection problems

Messages written while offline wait and send on reconnect. Any that fail are
marked, with a button to try again. Messages that others sent during a longer
disconnection can't be recovered, and the chat says so.

## Privacy and its limits

What the service can and can't see:

| | Message text | Encryption key | Display names | Who is connected |
| --- | --- | --- | --- | --- |
| This app's server | No | No | No | Yes, as random ids |
| Ably | No | No | **Yes** | Yes |
| Upstash Redis | No | No | No | Random ids and seat count only |

Worth knowing:

- **Anyone with the full link has the key.** That includes whatever app you use
  to send it.
- **The link stays in your browser's history**, key included. Removing it would
  break refreshing.
- **People can still take screenshots** or copy messages before a chat ends.
- Redis also holds short-lived rate-limit counters by IP address.

## Reference

### Routes

| Route | Purpose |
| --- | --- |
| `/` | Enter a name, choose seats, open a room |
| `/room/[roomId]` | The chat. The creator sees "End chat", guests see "Leave" |
| `/ended` | Shown after a chat ends |
| `POST /api/rooms/create` | Creates a room and returns the creator's seat |
| `POST /api/rooms/[roomId]/join` | Takes a seat, if there is one |
| `POST /api/rooms/[roomId]/status` | Members only. Seat count, and ends the chat if the creator is gone |
| `POST /api/rooms/[roomId]/leave` | Members only. Gives up the seat |
| `POST /api/rooms/[roomId]/close` | Creator only. Ends the chat |
| `POST /api/ably/token` | Members only. Issues a one-hour Ably token for this room |

Every API route is rate limited by IP address.

### Room data

One Redis hash per room, `room:{roomId}`, with a 12-hour expiry:

| Field | Meaning |
| --- | --- |
| `creatorClientId` | The creator's `memberId` |
| `maxParticipants` | Number of seats, 2 to 50 |
| `currentCount` | Seats taken |
| `status` | `open` or `locked`. An ended room is deleted |
| `createdAt` | Timestamp in milliseconds |
| `m:{memberId}` | SHA-256 hash of that member's seat secret |
| `hostMissingSince` | Only present while the creator is missing |

Joining runs as a single Lua script, so two people can't take the last seat.

### Ably channels

| Channel | Members can | Used for |
| --- | --- | --- |
| `room-{roomId}` | Publish, subscribe, enter presence | Messages, and who is connected |
| `control-{roomId}` | Subscribe only | The server's `session-closed` event, which members can't forge |

### Project structure

```
app/             Pages and API routes
components/      The writing pad and the pieces that sit on it
lib/useRoom.ts   Client-side room logic: joining, messaging, leaving, ending
lib/crypto.ts    Key generation, encryption and decryption (browser only)
lib/seats.ts     Seat secrets, and the check every member request goes through
lib/redis.ts     Redis client and the atomic Lua scripts
lib/ably.ts      Server-side Ably client, and ending a room
```

## Working on it

Rules to keep when changing the code:

- The key never goes into a request, browser storage or a log. Don't log full
  room URLs either, because they contain it.
- Message text is never stored or logged, not even temporarily.
- Never turn on message persistence or history for these Ably channels.
- A `memberId` is public. Only the seat secret proves who someone is.
- `locked` never goes back to `open`.
- Text only: no file or image support.
- No analytics or session replay on chat pages.

### Design

The app is modelled on a children's lift-and-erase writing pad: lifting the
sheet wipes it, just like ending a chat. The same pad carries every screen.

- **Colour:** a pale page, lilac film and dark aubergine ink. Yellow is only the
  pad's frame, and red is for ending or leaving a chat and for errors.
- **Type:** Bagel Fat One for headings and names being signed, Atkinson
  Hyperlegible Next for the rest. Both are served from the app's own domain.
- **Motion:** the lifting sheet is the only large animation, and it's off for
  people who prefer reduced motion.

### Ideas for later

- QR code for the invite link
- Multi-line messages and timestamps
- Typing indicators
- Encrypted display names
- Automated tests for joining, locking, seats and ending
