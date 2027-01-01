"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as Ably from "ably";
import { decryptMessage, encryptMessage, importKeyBase64 } from "./crypto";
import { controlChannel, roomChannel, type RoomStatus } from "./rooms";
import { clearSession, loadSession, saveSession, type Session } from "./session";

export type Phase =
  | "loading" // reading the link
  | "no-key" // missing or invalid key in the link
  | "name-entry"
  | "joining"
  | "connecting"
  | "chatting"
  | "full"
  | "unreachable"
  | "ending"; // the sheet is lifting

export interface ChatMessage {
  id: string;
  kind: "chat" | "system";
  senderName: string;
  /** Tells apart two people who picked the same name. */
  senderKey: string;
  text: string;
  timestamp: number;
  mine: boolean;
  delivery?: "sending" | "failed";
}

interface WireMessage {
  ciphertext: string;
  iv: string;
  senderName: string;
  timestamp: number;
  senderId?: string;
}

/** Matches the first half of the sheet-lift animation in globals.css. */
const LIFT_MS = 500;
const HOST_CHECK_MS = 15_000;

const post = (url: string, body: unknown = {}) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export function useRoom(roomId: string) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [here, setHere] = useState(1);
  const [seatsTaken, setSeatsTaken] = useState(1);
  const [full, setFull] = useState(false);
  const [online, setOnline] = useState(true);
  const [missingHost, setMissingHost] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // In-memory only. Never persisted, never sent anywhere.
  const cryptoKeyRef = useRef<CryptoKey | null>(null);
  const keyFragmentRef = useRef("");
  // Unique per tab, used only to skip our own echoes (a cloned tab shares the
  // seat, so its memberId isn't enough).
  const senderIdRef = useRef("");
  const ablyRef = useRef<Ably.Realtime | null>(null);
  const channelRef = useRef<Ably.RealtimeChannel | null>(null);
  const endedRef = useRef(false);

  const addSystemMessage = useCallback((text: string) => {
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        kind: "system",
        senderName: "",
        senderKey: "",
        text,
        timestamp: Date.now(),
        mine: false,
      },
    ]);
  }, []);

  /** Drops the connection, the key and the seat. Runs at most once. */
  const teardown = useCallback(() => {
    if (endedRef.current) return false;
    endedRef.current = true;
    cryptoKeyRef.current = null;
    keyFragmentRef.current = "";
    clearSession(roomId);
    ablyRef.current?.close();
    return true;
  }, [roomId]);

  const endSession = useCallback(() => {
    if (!teardown()) return;
    setPhase("ending");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(
      () => {
        setMessages([]);
        router.replace("/ended");
      },
      still ? 0 : LIFT_MS
    );
  }, [router, teardown]);

  // --- Step 1: read the key from the link, and any seat we already hold ---
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      const keyB64 = fragment.get("key") ?? "";
      try {
        const key = await importKeyBase64(keyB64);
        if (cancelled) return;
        cryptoKeyRef.current = key;
      } catch {
        if (!cancelled) setPhase("no-key");
        return;
      }
      keyFragmentRef.current = keyB64;
      senderIdRef.current ||= crypto.randomUUID();

      const stored = loadSession(roomId);
      if (stored) {
        setSeatsTaken(stored.seat.seatsTaken);
        setSession(stored);
        setPhase("connecting");
      } else {
        setPhase("name-entry");
      }
    })();

    // A page restored by the Back button has a dead connection.
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      cancelled = true;
      window.removeEventListener("pageshow", onShow);
    };
  }, [roomId]);

  // --- Step 2 (guests): take a seat ---
  async function join(rawName: string) {
    const name = rawName.trim();
    setError(null);
    if (!name) {
      setError("Enter a name so people know who's writing.");
      return;
    }
    setPhase("joining");
    try {
      const res = await post(`/api/rooms/${roomId}/join`);
      const data = await res.json();
      if (res.ok) {
        const next: Session = { name, seat: data.seat };
        saveSession(roomId, next);
        setSeatsTaken(next.seat.seatsTaken);
        setFull(next.seat.seatsTaken >= next.seat.maxParticipants);
        setSession(next);
        setPhase("connecting");
      } else if (data.reason === "full") {
        setPhase("full");
      } else if (data.reason === "ended") {
        router.replace("/ended");
      } else {
        setError(data.error ?? "You couldn't join. Try again.");
        setPhase("name-entry");
      }
    } catch {
      setError("No connection. Check your internet and try again.");
      setPhase("name-entry");
    }
  }

  /** Reports to the server and refreshes the seat count. */
  const checkStatus = useCallback(
    async (hostMissing: boolean) => {
      if (!session || endedRef.current) return;
      const { memberId, secret } = session.seat;
      try {
        const res = await post(`/api/rooms/${roomId}/status`, {
          memberId,
          secret,
          hostMissing,
        });
        if (res.status === 401 || res.status === 404) return endSession();
        if (!res.ok) return;
        const status: RoomStatus = await res.json();
        if (status.ended) return endSession();
        setSeatsTaken(status.seatsTaken);
        setFull(status.full);
      } catch {
        /* offline: the connection banner already says so */
      }
    },
    [roomId, session, endSession]
  );

  // --- Step 3: connect once we hold a seat ---
  useEffect(() => {
    if (!session) return;
    const { name, seat } = session;
    const { memberId, secret, hostId } = seat;
    const names = new Map<string, string>([[memberId, name]]);
    let disposed = false;
    let statusTimer: ReturnType<typeof setTimeout> | undefined;

    const ably = new Ably.Realtime({
      clientId: memberId,
      authCallback: async (_params, callback) => {
        try {
          const res = await post("/api/ably/token", { roomId, memberId, secret });
          if ((res.status === 401 || res.status === 404) && !disposed) {
            endSession();
          }
          if (!res.ok) throw new Error(`token request: ${res.status}`);
          callback(null, await res.json());
        } catch (err) {
          callback(err instanceof Error ? err.message : "token request", null);
        }
      },
    });
    ablyRef.current = ably;
    const channel = ably.channels.get(roomChannel(roomId));
    const control = ably.channels.get(controlChannel(roomId));
    channelRef.current = channel;

    const onMessage = async (msg: Ably.InboundMessage) => {
      const key = cryptoKeyRef.current;
      if (!key || !msg.data) return;
      const data = msg.data as WireMessage;
      if (data.senderId && data.senderId === senderIdRef.current) return;
      try {
        const text = await decryptMessage(key, data.ciphertext, data.iv);
        if (disposed || endedRef.current) return;
        setMessages((prev) => [
          ...prev,
          {
            id: msg.id ?? crypto.randomUUID(),
            kind: "chat",
            // Ably vouches for clientId, so prefer the name that seat entered
            // with over the one written in the message.
            senderName:
              names.get(msg.clientId ?? "") || data.senderName || "Someone",
            senderKey: msg.clientId ?? "",
            text,
            timestamp: data.timestamp || Date.now(),
            mine: false,
          },
        ]);
      } catch {
        // Wrong key or corrupted payload: skip. Never log content.
      }
    };

    const refreshMembers = async () => {
      try {
        const members = await channel.presence.get();
        if (disposed) return;
        for (const m of members) names.set(m.clientId, m.data?.name ?? "Someone");
        const ids = new Set(members.map((m) => m.clientId));
        setHere(ids.size);
        setMissingHost(
          ids.has(hostId) ? null : (names.get(hostId) ?? "The person who started it")
        );
      } catch {
        /* not attached right now; runs again on the next change */
      }
    };

    const onPresence = (m: Ably.PresenceMessage) => {
      if (m.action === "enter" || m.action === "leave") {
        const who = m.data?.name ?? names.get(m.clientId) ?? "Someone";
        names.set(m.clientId, who);
        if (m.clientId !== memberId) {
          addSystemMessage(`${who} ${m.action === "enter" ? "joined" : "left"}`);
        }
      }
      refreshMembers();
      // Spread out, so a full room doesn't ask all at once.
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => checkStatus(false), 300 + Math.random() * 700);
    };

    let attachedOnce = false;
    const onAttached = (change: Ably.ChannelStateChange) => {
      if (attachedOnce && !change.resumed) {
        addSystemMessage("Reconnected. You may have missed messages while you were away.");
      }
      attachedOnce = true;
    };
    channel.on(["attached", "update"], onAttached);

    ably.connection.on("connected", () => {
      setOnline(true);
      // Also catches a chat that ended while we were offline.
      checkStatus(false);
    });
    ably.connection.on(["disconnected", "suspended"], () => setOnline(false));
    ably.connection.on("failed", () => {
      if (!disposed && !endedRef.current) setPhase("unreachable");
    });

    (async () => {
      try {
        await Promise.all([
          control.subscribe("session-closed", endSession),
          channel.subscribe("message", onMessage),
          channel.presence.subscribe(onPresence),
        ]);
        await channel.presence.enter({ name });
        await refreshMembers();
        if (!disposed && !endedRef.current) setPhase("chatting");
      } catch {
        if (!disposed && !endedRef.current) setPhase("unreachable");
      }
    })();

    return () => {
      disposed = true;
      clearTimeout(statusTimer);
      ably.close();
    };
  }, [session, roomId, addSystemMessage, endSession, checkStatus]);

  // --- The creator has vanished: keep asking until they're back or it's over ---
  const hostIsMissing = missingHost !== null;
  useEffect(() => {
    if (phase !== "chatting" || !hostIsMissing || !online) return;
    checkStatus(true);
    const timer = setInterval(() => checkStatus(true), HOST_CHECK_MS);
    return () => clearInterval(timer);
  }, [phase, hostIsMissing, online, checkStatus]);

  // --- Sending (text only) ---
  async function deliver(id: string, text: string, timestamp: number) {
    const key = cryptoKeyRef.current;
    const channel = channelRef.current;
    if (!key || !channel || !session) return;
    const mark = (delivery?: ChatMessage["delivery"]) =>
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, delivery } : m))
      );
    mark("sending");
    try {
      // Fresh random IV every time; only ciphertext is published. While we're
      // briefly offline Ably holds this and sends it on reconnect.
      const { ciphertext, iv } = await encryptMessage(key, text);
      const wire: WireMessage = {
        ciphertext,
        iv,
        senderName: session.name,
        timestamp,
        senderId: senderIdRef.current,
      };
      await channel.publish("message", wire);
      mark(undefined);
    } catch {
      mark("failed");
    }
  }

  function send(raw: string) {
    const text = raw.trim();
    if (!text || !session) return;
    const id = crypto.randomUUID();
    const timestamp = Date.now();
    setMessages((prev) => [
      ...prev,
      {
        id,
        kind: "chat",
        senderName: session.name,
        senderKey: "me",
        text,
        timestamp,
        mine: true,
        delivery: "sending",
      },
    ]);
    deliver(id, text, timestamp);
  }

  function retry(message: ChatMessage) {
    deliver(message.id, message.text, message.timestamp);
  }

  // --- Leaving (guests) and ending (creator) ---
  async function leave() {
    if (!session) return;
    const { memberId, secret } = session.seat;
    try {
      await post(`/api/rooms/${roomId}/leave`, { memberId, secret });
    } catch {
      /* leaving still works; the seat just stays taken */
    }
    if (!teardown()) return;
    setMessages([]);
    router.replace("/");
  }

  /** Returns false if the chat is still running. */
  async function end(): Promise<boolean> {
    if (!session) return false;
    const { memberId, secret } = session.seat;
    try {
      const res = await post(`/api/rooms/${roomId}/close`, { memberId, secret });
      if (!res.ok) return false;
    } catch {
      return false;
    }
    endSession();
    return true;
  }

  /** Built in the browser only: it contains the key. */
  const inviteUrl = () =>
    `${window.location.origin}/room/${roomId}#key=${keyFragmentRef.current}`;

  return {
    phase,
    error,
    messages,
    here,
    seatsTaken,
    full,
    online,
    missingHost,
    isHost: !!session && session.seat.memberId === session.seat.hostId,
    maxParticipants: session?.seat.maxParticipants ?? 0,
    join,
    send,
    retry,
    leave,
    end,
    inviteUrl,
  };
}
