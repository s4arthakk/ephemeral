"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import * as Ably from "ably";
import {
  importKeyBase64,
  encryptMessage,
  decryptMessage,
} from "@/lib/crypto";

type Phase =
  | "loading" // reading fragment / sessionStorage
  | "name-entry" // joiner needs to enter a display name
  | "joining" // join API call in flight
  | "connecting" // Ably connection being established
  | "chatting" // live
  | "rejected" // join failed (full / ended / not found)
  | "no-key"; // missing/invalid key fragment

interface ChatMessage {
  id: string;
  kind: "chat" | "system";
  senderName: string;
  text: string;
  timestamp: number;
  mine: boolean;
}

export default function RoomPage() {
  const params = useParams<{ roomId: string }>();
  const router = useRouter();
  const roomId = params.roomId;

  const [phase, setPhase] = useState<Phase>("loading");
  const [rejectReason, setRejectReason] = useState<string>("");
  const [nameInput, setNameInput] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [isCreator, setIsCreator] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [participantCount, setParticipantCount] = useState(1);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // In-memory only. Never persisted, never sent anywhere.
  const cryptoKeyRef = useRef<CryptoKey | null>(null);
  const keyFragmentRef = useRef<string>("");
  const clientIdRef = useRef<string>("");
  // Unique per-tab id used ONLY to filter out our own message echoes.
  // (clientId can be duplicated if a tab is cloned; this never can.)
  const senderIdRef = useRef<string>("");
  const ablyRef = useRef<Ably.Realtime | null>(null);
  const channelRef = useRef<Ably.RealtimeChannel | null>(null);
  const endedRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const addSystemMessage = useCallback((text: string) => {
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        kind: "system",
        senderName: "",
        text,
        timestamp: Date.now(),
        mine: false,
      },
    ]);
  }, []);

  const endSession = useCallback(() => {
    if (endedRef.current) return;
    endedRef.current = true;
    // Wipe all in-memory state before leaving.
    setMessages([]);
    cryptoKeyRef.current = null;
    keyFragmentRef.current = "";
    try {
      channelRef.current?.unsubscribe();
      ablyRef.current?.close();
    } catch {
      /* ignore */
    }
    router.replace("/ended");
  }, [router]);

  // --- Step 1: read the key fragment + role handoff on mount ---
  useEffect(() => {
    if (!roomId) return;

    // Read encryption key from the URL fragment (client-side only —
    // browsers never send fragments to servers).
    const hash = window.location.hash.replace(/^#/, "");
    const fragParams = new URLSearchParams(hash);
    const keyB64 = fragParams.get("key") ?? "";

    if (!keyB64) {
      setPhase("no-key");
      return;
    }
    keyFragmentRef.current = keyB64;
    if (!senderIdRef.current) {
      senderIdRef.current = crypto.randomUUID();
    }

    let cancelled = false;
    (async () => {
      try {
        cryptoKeyRef.current = await importKeyBase64(keyB64);
      } catch {
        if (!cancelled) setPhase("no-key");
        return;
      }
      if (cancelled) return;

      // Creator handoff (set by the landing page). Contains name/role/clientId
      // only — never the key.
      const stored = sessionStorage.getItem(`ephemeral-room-${roomId}`);
      if (stored) {
        try {
          const { name, role, clientId } = JSON.parse(stored);
          if (role === "creator" && name && clientId) {
            clientIdRef.current = clientId;
            setDisplayName(name);
            setIsCreator(true);
            setPhase("connecting");
            return;
          }
        } catch {
          /* fall through to joiner flow */
        }
      }

      // Joiner flow: needs a display name first.
      clientIdRef.current = crypto
        .randomUUID()
        .replace(/-/g, "")
        .slice(0, 32);
      setPhase("name-entry");
    })();

    return () => {
      cancelled = true;
    };
  }, [roomId]);

  // --- Step 2 (joiners): join the room via the atomic API ---
  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setError("Please enter a display name.");
      return;
    }
    setPhase("joining");
    try {
      const res = await fetch(`/api/rooms/${roomId}/join`, { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setRejectReason(data.error ?? "Unable to join this chat.");
        setPhase("rejected");
        return;
      }
      setDisplayName(trimmed);
      setPhase("connecting");
    } catch {
      setError("Network error. Please try again.");
      setPhase("name-entry");
    }
  }

  // --- Step 3: connect to Ably once we have a name + key ---
  // NOTE: deliberately NOT keyed on `phase` — when the connection succeeds we
  // set phase to "chatting", and if `phase` were a dependency, React would
  // re-run this effect and its cleanup would close the live Ably connection.
  // `displayName` is only ever set once, at the moment we're ready to connect.
  useEffect(() => {
    if (!displayName || !roomId) return;

    const clientId = clientIdRef.current;
    const channelName = `room-${roomId}`;

    const ably = new Ably.Realtime({
      authCallback: async (_tokenParams, callback) => {
        try {
          const res = await fetch("/api/ably/token", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ roomId, clientId }),
          });
          if (!res.ok) throw new Error("token request failed");
          const tokenRequest = await res.json();
          callback(null, tokenRequest);
        } catch (err) {
          // Diagnostic only — no plaintext/keys involved in auth.
          console.error("[ably-auth] token request failed:", err);
          callback(err as string, null);
        }
      },
      clientId,
    });
    ablyRef.current = ably;

    const channel = ably.channels.get(channelName);
    channelRef.current = channel;

    // Incoming encrypted messages → decrypt locally → render.
    channel.subscribe("message", async (msg) => {
      const key = cryptoKeyRef.current;
      if (!key || !msg.data) return;
      const { ciphertext, iv, senderName, timestamp, senderId } = msg.data as {
        ciphertext: string;
        iv: string;
        senderName: string;
        timestamp: number;
        senderId?: string;
      };
      // Skip our own echo (rendered locally at send time). Uses the unique
      // per-tab senderId so cloned tabs / shared clientIds can't collide.
      if (senderId && senderId === senderIdRef.current) return;
      try {
        const text = await decryptMessage(key, ciphertext, iv);
        setMessages((prev) => [
          ...prev,
          {
            id: msg.id ?? crypto.randomUUID(),
            kind: "chat",
            senderName: senderName || "Anonymous",
            text,
            timestamp: timestamp || Date.now(),
            mine: false,
          },
        ]);
      } catch {
        // Wrong key or corrupted payload — silently skip. Never log content.
      }
    });

    // Session close: wipe local state and redirect everyone.
    channel.subscribe("session-closed", () => {
      endSession();
    });

    // Presence: join/leave notices + live participant count.
    const refreshCount = async () => {
      try {
        const members = await channel.presence.get();
        setParticipantCount(members.length);
      } catch {
        /* ignore */
      }
    };

    channel.presence.subscribe("enter", (member) => {
      const name = (member.data as { name?: string })?.name ?? "Someone";
      if (member.clientId !== clientId) {
        addSystemMessage(`${name} joined`);
      }
      refreshCount();
    });

    channel.presence.subscribe("leave", (member) => {
      const name = (member.data as { name?: string })?.name ?? "Someone";
      if (member.clientId !== clientId) {
        addSystemMessage(`${name} left`);
      }
      refreshCount();
    });

    let entered = false;
    ably.connection.on("connected", async () => {
      if (entered) return;
      entered = true;
      try {
        await channel.presence.enter({ name: displayName });
        await refreshCount();
        setPhase("chatting");
      } catch {
        setError("Failed to enter the room.");
      }
    });

    ably.connection.on("failed", (stateChange) => {
      console.error("[ably] connection failed:", stateChange.reason);
      setRejectReason("Could not connect to the chat service.");
      setPhase("rejected");
    });

    ably.connection.on("disconnected", (stateChange) => {
      console.error("[ably] disconnected:", stateChange.reason);
    });

    ably.connection.on("suspended", (stateChange) => {
      console.error("[ably] suspended:", stateChange.reason);
    });

    return () => {
      try {
        channel.unsubscribe();
        channel.presence.unsubscribe();
        ably.close();
      } catch {
        /* ignore */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayName, roomId]);

  // --- Creator-leaves auto-close & best-effort leave on tab close ---
  useEffect(() => {
    if (phase !== "chatting" || !roomId) return;

    const handleUnload = () => {
      if (endedRef.current) return;
      if (isCreator) {
        // Creator leaving closes the session for everyone.
        try {
          channelRef.current?.publish("session-closed", { reason: "creator-left" });
        } catch {
          /* ignore */
        }
        navigator.sendBeacon(
          `/api/rooms/${roomId}/close`,
          new Blob([JSON.stringify({ clientId: clientIdRef.current })], {
            type: "application/json",
          })
        );
      } else {
        navigator.sendBeacon(`/api/rooms/${roomId}/leave`);
      }
    };

    window.addEventListener("pagehide", handleUnload);
    return () => window.removeEventListener("pagehide", handleUnload);
  }, [phase, isCreator, roomId]);

  // Auto-scroll to newest message.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // --- Sending messages (text only) ---
  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    const key = cryptoKeyRef.current;
    const channel = channelRef.current;
    if (!text || !key || !channel) return;

    setDraft("");
    const timestamp = Date.now();

    // Render locally immediately.
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        kind: "chat",
        senderName: displayName,
        text,
        timestamp,
        mine: true,
      },
    ]);

    try {
      // Encrypt client-side with a fresh random IV; publish ciphertext only.
      const { ciphertext, iv } = await encryptMessage(key, text);
      await channel.publish("message", {
        ciphertext,
        iv,
        senderName: displayName,
        timestamp,
        senderId: senderIdRef.current,
      });
    } catch (err) {
      // Diagnostic only — Ably error objects contain codes/status, never
      // message plaintext (we only ever publish ciphertext).
      console.error("[ably] publish failed:", err);
      addSystemMessage("Failed to send a message.");
    }
  }

  // --- Leave (participant) ---
  async function handleLeave() {
    if (endedRef.current) return;
    try {
      await channelRef.current?.presence.leave();
    } catch {
      /* ignore */
    }
    try {
      await fetch(`/api/rooms/${roomId}/leave`, { method: "POST" });
    } catch {
      /* ignore */
    }
    endedRef.current = true;
    setMessages([]);
    cryptoKeyRef.current = null;
    try {
      ablyRef.current?.close();
    } catch {
      /* ignore */
    }
    router.replace("/");
  }

  // --- Close (creator only) ---
  async function handleClose() {
    if (endedRef.current) return;
    try {
      // Tell everyone first so they get kicked immediately.
      await channelRef.current?.publish("session-closed", {
        reason: "creator-closed",
      });
    } catch {
      /* ignore */
    }
    try {
      await fetch(`/api/rooms/${roomId}/close`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: clientIdRef.current }),
      });
    } catch {
      /* ignore */
    }
    endSession();
  }

  // --- Copy share link (includes the #key fragment, built client-side) ---
  async function handleCopyLink() {
    const url = `${window.location.origin}/room/${roomId}#key=${keyFragmentRef.current}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }

  // ---------- render ----------

  if (phase === "loading") {
    return (
      <main className="center-screen">
        <p>Loading…</p>
      </main>
    );
  }

  if (phase === "no-key") {
    return (
      <main className="center-screen">
        <h1>Missing encryption key</h1>
        <p>
          This link is incomplete — it doesn&apos;t contain the room&apos;s
          encryption key. Ask the person who invited you to re-share the full
          link (including everything after the <code>#</code>).
        </p>
      </main>
    );
  }

  if (phase === "rejected") {
    return (
      <main className="center-screen">
        <h1>Can&apos;t join this chat</h1>
        <p>{rejectReason}</p>
      </main>
    );
  }

  if (phase === "name-entry" || phase === "joining") {
    return (
      <main className="container">
        <div className="card">
          <h1>Join this chat</h1>
          <p className="subtitle">
            You&apos;ve been invited to an end-to-end encrypted chat. Enter a
            display name to join.
          </p>
          <form onSubmit={handleJoin}>
            <label htmlFor="join-name">Your display name</label>
            <input
              id="join-name"
              type="text"
              value={nameInput}
              maxLength={32}
              placeholder="e.g. Sam"
              onChange={(e) => setNameInput(e.target.value)}
              autoComplete="off"
              disabled={phase === "joining"}
            />
            <button
              className="btn-primary"
              type="submit"
              disabled={phase === "joining"}
            >
              {phase === "joining" ? "Joining…" : "Join chat"}
            </button>
            {error && <p className="error">{error}</p>}
          </form>
        </div>
      </main>
    );
  }

  if (phase === "connecting") {
    return (
      <main className="center-screen">
        <p>Connecting securely…</p>
      </main>
    );
  }

  return (
    <main className="chat-page">
      <header className="chat-header">
        <div className="room-meta">
          <span className="room-title">Ephemeral chat</span>
          <span className="participants">
            {participantCount} participant{participantCount === 1 ? "" : "s"}{" "}
            online · E2E encrypted
          </span>
        </div>
        <div className="actions">
          <button className="btn-ghost" onClick={handleCopyLink}>
            {copied ? "Copied!" : "Copy invite link"}
          </button>
          {isCreator ? (
            <button className="btn-danger" onClick={handleClose}>
              Close chat
            </button>
          ) : (
            <button className="btn-danger" onClick={handleLeave}>
              Leave
            </button>
          )}
        </div>
      </header>

      <div className="messages">
        {messages.map((m) =>
          m.kind === "system" ? (
            <div key={m.id} className="msg system">
              {m.text}
            </div>
          ) : (
            <div key={m.id} className={`msg ${m.mine ? "mine" : "theirs"}`}>
              {!m.mine && <span className="sender">{m.senderName}</span>}
              {m.text}
            </div>
          )
        )}
        <div ref={messagesEndRef} />
      </div>

      <form className="composer" onSubmit={handleSend}>
        <input
          type="text"
          value={draft}
          maxLength={2000}
          placeholder="Type a message…"
          onChange={(e) => setDraft(e.target.value)}
          autoComplete="off"
        />
        <button type="submit" disabled={!draft.trim()}>
          Send
        </button>
      </form>
    </main>
  );
}
