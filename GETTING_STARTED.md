# Getting started

How to run [Ephemeral](README.md) on your computer, and how to put it online.

## What you need

- [Node.js](https://nodejs.org) 20.9 or newer
- An [Ably](https://ably.com) account, for realtime messaging
- An [Upstash](https://upstash.com) account, for a Redis database

## 1. Get the code

```bash
git clone https://github.com/s4arthakk/ephemeral.git
cd ephemeral
npm install
```

## 2. Add your keys

Copy the example file:

```bash
cp .env.local.example .env.local
```

Then fill in the three values:

| Variable | Where to find it |
| --- | --- |
| `ABLY_API_KEY` | Create an app in Ably, then open its API keys. The key needs to be able to publish, subscribe and use presence. |
| `UPSTASH_REDIS_REST_URL` | Create a Redis database in Upstash, then copy the REST URL. |
| `UPSTASH_REDIS_REST_TOKEN` | Next to the REST URL. Use the standard token, not the read-only one. |

These are server-side secrets. Git ignores `.env.local`, so keep them there and
never commit them.

In Ably, leave message persistence off. The app relies on messages not being
stored.

## 3. Run it

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## 4. Try a chat

1. Enter a name, choose the number of seats and select **Open the room**.
2. Select **Copy link**.
3. Open the link in a private window or another browser, and join with a
   different name.
4. Send a few messages, then select **End chat** in the first window. Both
   windows should be wiped.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the development server |
| `npm run build` | Makes a production build. Needs internet access to download the fonts |
| `npm start` | Runs the production build |
| `npm run typecheck` | Checks the TypeScript types |

## Put it online

The app is made for [Vercel](https://vercel.com):

1. Import the repository as a new project.
2. Add the same three environment variables in the project's settings.
3. Deploy.

If you change a variable later, redeploy for it to take effect.

## If something goes wrong

**The room won't open, and the terminal says `ENOTFOUND`.**
The Redis address doesn't exist. Check `UPSTASH_REDIS_REST_URL`, and check in
Upstash that the database hasn't been deleted. If it has, create a new one and
update both Redis values.

**The room opens, but shows "Can't reach the chat" or stays on "Connecting…".**
Check `ABLY_API_KEY`. It should be the whole key, including the part after the
colon.

**Changes to `.env.local` don't seem to work.**
Restart the server. Values in `.env.local` also override the same ones in
`.env`, so check you don't have an old copy in the other file.

**It doesn't work from a phone on the same network.**
Browsers only allow encryption on `https://` addresses and on `localhost`, so an
address like `http://192.168.1.7:3000` can't work. Use a deployed version to
test on a phone. An invite link that starts with `localhost` only works on your
own computer.

**"Too many attempts."**
Each IP address can open 10 rooms and make 30 join attempts a minute. Wait a
minute and try again.
