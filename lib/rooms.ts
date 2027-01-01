// Shared by server and client. No secrets or server imports here.

export const MIN_PARTICIPANTS = 2;
export const MAX_PARTICIPANTS = 50;

/** How long the creator can be disconnected before the chat ends. */
export const HOST_GRACE_MS = 60_000;

/** Everyone in a room can publish and read here (ciphertext only). */
export const roomChannel = (roomId: string) => `room-${roomId}`;

/** Only the server can publish here, so a "session-closed" can't be forged. */
export const controlChannel = (roomId: string) => `control-${roomId}`;

/** What a browser gets back when it takes a seat. */
export interface Seat {
  memberId: string; // public: other members can see it
  secret: string; // private: proves this browser holds the seat
  hostId: string;
  maxParticipants: number;
  seatsTaken: number;
}

export interface RoomStatus {
  ended: boolean;
  seatsTaken: number;
  full: boolean;
}
