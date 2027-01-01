import type { Seat } from "./rooms";

/**
 * Lets a refresh return to the same seat instead of taking another one.
 * Holds the name and seat only, NEVER the encryption key. Lives in this tab's
 * sessionStorage and is removed when the chat ends.
 */
export interface Session {
  name: string;
  seat: Seat;
}

const storageKey = (roomId: string) => `ephemeral-room-${roomId}`;

export function saveSession(roomId: string, session: Session) {
  sessionStorage.setItem(storageKey(roomId), JSON.stringify(session));
}

export function loadSession(roomId: string): Session | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(storageKey(roomId)) ?? "null");
    return s?.name && s?.seat?.memberId && s?.seat?.secret ? s : null;
  } catch {
    return null;
  }
}

export function clearSession(roomId: string) {
  sessionStorage.removeItem(storageKey(roomId));
}
