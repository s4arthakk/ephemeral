/**
 * Client-side ONLY Web Crypto helpers (AES-GCM, 256-bit).
 *
 * The room key lives exclusively in the browser:
 *  - generated with crypto.subtle.generateKey on the creator's machine
 *  - shared via the URL *fragment* (#key=...), which browsers never send
 *    to any server in HTTP requests
 *  - held in memory only — never localStorage/sessionStorage, never logged,
 *    never included in any fetch/API/Ably call
 */

// --- base64url helpers (URL-fragment-safe, no padding) ---

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// --- key lifecycle ---

export async function generateRoomKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true, // extractable, so we can export it into the URL fragment
    ["encrypt", "decrypt"]
  );
}

export async function exportKeyBase64(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  return bytesToBase64Url(new Uint8Array(raw));
}

export async function importKeyBase64(b64url: string): Promise<CryptoKey> {
  const raw = base64UrlToBytes(b64url);
  if (raw.length !== 32) throw new Error("Invalid key length");
  return crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

// --- message encryption/decryption ---

export interface EncryptedPayload {
  ciphertext: string; // base64url
  iv: string; // base64url, 12 random bytes, fresh per message
}

export async function encryptMessage(
  key: CryptoKey,
  plaintext: string
): Promise<EncryptedPayload> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    encoded as BufferSource
  );
  return {
    ciphertext: bytesToBase64Url(new Uint8Array(ct)),
    iv: bytesToBase64Url(iv),
  };
}

export async function decryptMessage(
  key: CryptoKey,
  ciphertext: string,
  iv: string
): Promise<string> {
  const ct = base64UrlToBytes(ciphertext);
  const ivBytes = base64UrlToBytes(iv);
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ivBytes as BufferSource },
    key,
    ct as BufferSource
  );
  return new TextDecoder().decode(pt);
}
