"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { NameField } from "@/components/NameField";
import { Pad } from "@/components/Pad";
import { exportKeyBase64, generateRoomKey } from "@/lib/crypto";
import { MAX_PARTICIPANTS, MIN_PARTICIPANTS } from "@/lib/rooms";
import { saveSession } from "@/lib/session";

const SEAT_CHOICES = [2, 3, 4, 5, 6, 8, 12];

export default function LandingPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [seats, setSeats] = useState("4");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a name so people know who’s writing.");
      return;
    }
    const maxParticipants = Number(seats);
    if (
      !Number.isInteger(maxParticipants) ||
      maxParticipants < MIN_PARTICIPANTS ||
      maxParticipants > MAX_PARTICIPANTS
    ) {
      setError(`Choose between ${MIN_PARTICIPANTS} and ${MAX_PARTICIPANTS} seats.`);
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/rooms/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxParticipants }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error ?? "The room couldn’t be opened. Try again.");
      }

      // The AES-GCM 256-bit key is made here, in the browser. It goes into the
      // URL fragment only, never into any request or storage.
      const key = await exportKeyBase64(await generateRoomKey());
      saveSession(data.roomId, { name: trimmed, seat: data.seat });
      router.push(`/room/${data.roomId}#key=${key}`);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? "No connection. Check your internet and try again."
          : (err as Error).message
      );
      setCreating(false);
    }
  }

  return (
    <main className="stage stage-start">
      <div className="pitch">
        <h1>A chat room that wipes clean</h1>
        <p>
          Write to a few people in private. When you end the chat, it disappears
          from everyone’s screen, and there is no saved copy to go back to.
        </p>
      </div>
      <Pad>
        <form className="film-form" onSubmit={handleCreate} noValidate>
          <NameField
            value={name}
            onChange={setName}
            disabled={creating}
            error={error}
          />
          <fieldset disabled={creating}>
            <legend>Seats, including yours</legend>
            <div className="seat-picker">
              {SEAT_CHOICES.map((n) => (
                <label key={n}>
                  <input
                    type="radio"
                    name="seats"
                    value={n}
                    checked={seats === String(n)}
                    onChange={() => setSeats(String(n))}
                  />
                  <span>{n}</span>
                </label>
              ))}
              <label className="seat-other">
                or up to {MAX_PARTICIPANTS}
                <input
                  type="number"
                  inputMode="numeric"
                  min={MIN_PARTICIPANTS}
                  max={MAX_PARTICIPANTS}
                  value={seats}
                  onChange={(e) => setSeats(e.target.value)}
                />
              </label>
            </div>
            <p className="note">
              Once every seat is taken, the link stops working for good.
            </p>
          </fieldset>
          <div className="film-actions">
            <button className="btn" disabled={creating}>
              {creating ? "Opening…" : "Open the room"}
            </button>
            {error && (
              <p className="error" id="form-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </form>
      </Pad>
    </main>
  );
}
