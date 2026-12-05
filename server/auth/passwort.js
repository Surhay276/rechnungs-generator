// Passwort-Hashing mit scrypt aus node:crypto (keine Abhängigkeit).
// Format: scrypt$N$r$p$salzB64$hashB64 (N=2^15, r=8, p=1, 64 Byte Hash, 16 Byte Salz).
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';

export const SCRYPT_N = 2 ** 15;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
const HASH_LAENGE = 64;
const SALZ_LAENGE = 16;

export const PASSWORT_MIN = 10;
export const PASSWORT_MAX = 200;

// scrypt braucht etwa 128 * N * r Byte; doppelt so viel erlauben.
const maxmem = (n, r) => 256 * n * r;

function scryptAsync(passwort, salz, n, r, p, laenge) {
  return new Promise((resolve, reject) => {
    scrypt(passwort, salz, laenge, { N: n, r, p, maxmem: maxmem(n, r) }, (err, key) => {
      if (err) reject(err); else resolve(key);
    });
  });
}

/** Erzeugt den gespeicherten Hash für ein Passwort. */
export async function hashPasswort(passwort) {
  const salz = randomBytes(SALZ_LAENGE);
  const hash = await scryptAsync(String(passwort).normalize('NFC'), salz, SCRYPT_N, SCRYPT_R, SCRYPT_P, HASH_LAENGE);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salz.toString('base64')}$${hash.toString('base64')}`;
}

/** Zerlegt einen gespeicherten Hash; null, wenn das Format nicht passt oder die Parameter unplausibel sind. */
export function leseHash(gespeichert) {
  const teile = String(gespeichert ?? '').split('$');
  if (teile.length !== 6 || teile[0] !== 'scrypt') return null;
  const [n, r, p] = teile.slice(1, 4).map(Number);
  // Grenzen schützen vor manipulierten Werten (Speicher, Laufzeit)
  if (!Number.isInteger(n) || n < 2 ** 10 || n > 2 ** 20 || (n & (n - 1)) !== 0) return null;
  if (!Number.isInteger(r) || r < 1 || r > 32 || !Number.isInteger(p) || p < 1 || p > 16) return null;
  const salz = Buffer.from(teile[4], 'base64');
  const hash = Buffer.from(teile[5], 'base64');
  if (salz.length < 8 || hash.length < 32 || hash.length > 128) return null;
  return { n, r, p, salz, hash };
}

/** Prüft ein Passwort gegen den gespeicherten Hash in konstanter Zeit. */
export async function pruefePasswort(passwort, gespeichert) {
  const h = leseHash(gespeichert);
  if (!h) return false;
  const ist = await scryptAsync(String(passwort ?? '').normalize('NFC'), h.salz, h.n, h.r, h.p, h.hash.length);
  return ist.length === h.hash.length && timingSafeEqual(ist, h.hash);
}

/** true, wenn der Hash mit älteren Parametern erzeugt wurde. */
export function brauchtNeuenHash(gespeichert) {
  const h = leseHash(gespeichert);
  return !h || h.n !== SCRYPT_N || h.r !== SCRYPT_R || h.p !== SCRYPT_P || h.hash.length !== HASH_LAENGE;
}

/** Länge prüfen (Zeichen, nicht Byte). */
export function passwortLaengeOk(passwort) {
  if (typeof passwort !== 'string') return false;
  const laenge = [...passwort].length;
  return laenge >= PASSWORT_MIN && laenge <= PASSWORT_MAX;
}

// Sehr häufige Passwörter (gleiche Liste wie konto/js/passwort-staerke.js, ein Test hält beide gleich).
// Abgelehnt wird, was nach Kleinschreibung, ohne Sonderzeichen und ohne angehängte Ziffern auf der Liste steht
// (z. B. „Passwort2026!“), sowie ein einziges wiederholtes Zeichen oder eine reine Tastatur-/Zahlenfolge.
export const HAEUFIGE_PASSWOERTER = Object.freeze([
  'passwort', 'password', 'kennwort', 'saldwell', 'qwertz', 'qwerty', 'asdfgh', 'yxcvbn', 'letmein', 'iloveyou',
  'hallo', 'hallihallo', 'willkommen', 'welcome', 'geheim', 'admin', 'administrator', 'login', 'test', 'master',
  'sommer', 'winter', 'fruehling', 'herbst', 'schatz', 'schatzi', 'fussball', 'football', 'baseball', 'dragon',
  'monkey', 'sunshine', 'princess', 'abc', 'abcdef', 'rechnung', 'deutschland', 'berlin', 'hamburg', 'muenchen',
  '123456', '1234567', '12345678', '123456789', '1234567890', '0123456789', '987654321', '111111', '000000', '666666',
]);
const HAEUFIG_SET = new Set(HAEUFIGE_PASSWOERTER);
const FOLGEN = ['01234567890123456789', '98765432109876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertzuiopasdfghjklyxcvbnm', 'qwertyuiopasdfghjklzxcvbnm'];

/** true, wenn das Passwort zu bekannt oder zu einfach ist (unabhängig von der Länge). */
export function passwortZuBekannt(passwort) {
  if (typeof passwort !== 'string') return false;
  const kern = passwort.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{Nd}]/gu, '');
  if (!kern) return true;
  if (HAEUFIG_SET.has(kern)) return true;
  const ohneZiffern = kern.replace(/\d+$/u, '');
  if (ohneZiffern && HAEUFIG_SET.has(ohneZiffern)) return true;
  if (/^(.)\1*$/u.test(kern)) return true;
  if ([kern, ohneZiffern].some((k) => k.length >= 4 && FOLGEN.some((f) => f.includes(k)))) return true;
  return false;
}
