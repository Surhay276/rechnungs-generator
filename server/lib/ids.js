// IDs und Token für den Server (ohne Abhängigkeiten).
import { randomBytes, createHash } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford-Base32

/** ULID: 10 Zeichen Zeit (ms) + 16 Zeichen Zufall, 26 Zeichen, zeitlich sortierbar. */
export function ulid(now = Date.now()) {
  let zeit = '';
  let t = Math.floor(now);
  for (let i = 0; i < 10; i++) {
    zeit = ALPHABET[t % 32] + zeit;
    t = Math.floor(t / 32);
  }
  const zufall = randomBytes(16);
  let rest = '';
  for (let i = 0; i < 16; i++) rest += ALPHABET[zufall[i] % 32];
  return zeit + rest;
}

export const ULID_MUSTER = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** Zufälliger Token für Cookies und E-Mail-Links (base64url, 256 Bit). */
export function neuerToken() {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 roh (Buffer, 32 Byte): so werden Token in der Datenbank gespeichert. */
export function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest();
}
