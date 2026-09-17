"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { generateRoomKey, exportKeyBase64 } from "@/lib/crypto";

export default function LandingPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [maxParticipants, setMaxParticipants] = useState(5);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setError("Please enter a display name.");
      return;
    }
    if (
      !Number.isInteger(maxParticipants) ||
      maxParticipants < 2 ||
      maxParticipants > 50
    ) {
      setError("Max participants must be between 2 and 50.");
      return;
    }

    setCreating(true);
    try {
      // Stable per-tab client id (identifies the creator to the server;
      // no account, no auth beyond this).
      const clientId = crypto.randomUUID().replace(/-/g, "").slice(0, 32);

      const res = await fetch("/api/rooms/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxParticipants, creatorClientId: clientId }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Failed to create the chat.");
      }

      const { roomId } = await res.json();

      // Generate the AES-GCM 256-bit key CLIENT-SIDE, after room creation.
      // It goes into the URL fragment only — never in any request.
      const key = await generateRoomKey();
      const keyB64 = await exportKeyBase64(key);

      // sessionStorage holds only name/role/clientId for the redirect handoff
      // — NEVER the encryption key.
      sessionStorage.setItem(
        `ephemeral-room-${roomId}`,
        JSON.stringify({ name: trimmed, role: "creator", clientId })
      );

      router.push(`/room/${roomId}#key=${keyB64}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setCreating(false);
    }
  }

  return (
    <main className="container">
      <div className="card">
        <span className="badge">End-to-end encrypted · Nothing stored</span>
        <h1>Ephemeral Chat</h1>
        <p className="subtitle">
          Start a secure, disposable chat room. Messages are encrypted in your
          browser and vanish forever when the session ends.
        </p>

        <form onSubmit={handleCreate}>
          <label htmlFor="name">Your display name</label>
          <input
            id="name"
            type="text"
            value={name}
            maxLength={32}
            placeholder="e.g. Alex"
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
          />

          <label htmlFor="max">Max participants (2–50)</label>
          <input
            id="max"
            type="number"
            min={2}
            max={50}
            value={maxParticipants}
            onChange={(e) => setMaxParticipants(Number(e.target.value))}
          />

          <button className="btn-primary" type="submit" disabled={creating}>
            {creating ? "Creating…" : "Start secure chat"}
          </button>

          {error && <p className="error">{error}</p>}
        </form>
      </div>
    </main>
  );
}
