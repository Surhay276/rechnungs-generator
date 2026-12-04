// Sitzungen in der Tabelle sessions. Gespeichert wird nur der SHA-256 des Tokens.
import { neuerToken, sha256 } from '../lib/ids.js';

export const SITZUNG_DAUER_MS = 30 * 24 * 60 * 60 * 1000; // 30 Tage, gleitend
export const LAST_SEEN_INTERVALL_MS = 10 * 60 * 1000; // höchstens alle 10 Minuten schreiben

/** Legt eine Sitzung an und liefert den Token (nur für das Cookie). */
export async function erstelleSitzung(db, userId, { ip, userAgent } = {}, jetzt = new Date()) {
  const token = neuerToken();
  const ablauf = new Date(jetzt.getTime() + SITZUNG_DAUER_MS);
  await db.query(
    'INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, user_agent, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [sha256(token), userId, jetzt, ablauf, jetzt, kuerze(userAgent, 255), ip ? sha256(ip) : null],
  );
  return token;
}

function kuerze(text, max) {
  if (typeof text !== 'string' || text === '') return null;
  return [...text].slice(0, max).join('');
}

/**
 * Lädt die Sitzung zum Token samt Nutzer und Firma.
 * Ergebnis: null (unbekannt, abgelaufen oder Nutzer gelöscht) oder
 *   { hash, konto, erneuert } (erneuert = Ablauf verschoben, Cookie neu setzen).
 */
export async function ladeSitzung(db, token, jetzt = new Date()) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const hash = sha256(token);
  const [zeilen] = await db.query(
    `SELECT s.expires_at, s.last_seen_at, u.id, u.email, u.locale, u.email_verified_at, u.deleted_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
    [hash],
  );
  const z = zeilen[0];
  if (!z) return null;
  if (z.deleted_at || new Date(z.expires_at).getTime() <= jetzt.getTime()) {
    await db.query('DELETE FROM sessions WHERE id = ?', [hash]);
    return null;
  }
  let erneuert = false;
  if (jetzt.getTime() - new Date(z.last_seen_at).getTime() >= LAST_SEEN_INTERVALL_MS) {
    await db.query('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?',
      [jetzt, new Date(jetzt.getTime() + SITZUNG_DAUER_MS), hash]);
    erneuert = true;
  }
  const konto = await ladeKonto(db, z);
  return { hash, konto, erneuert };
}

/** Baut request.konto aus einer users-Zeile (id, email, locale, email_verified_at). */
export async function ladeKonto(db, user) {
  const [firmen] = await db.query(
    `SELECT c.id, c.name, c.plan, m.role
       FROM company_members m JOIN companies c ON c.id = m.company_id
      WHERE m.user_id = ?
      ORDER BY (m.role = 'owner') DESC, m.created_at ASC
      LIMIT 1`,
    [user.id],
  );
  const f = firmen[0];
  return {
    user: { id: user.id, email: user.email, locale: user.locale, emailVerified: Boolean(user.email_verified_at) },
    company: f ? { id: f.id, name: f.name, plan: f.plan, role: f.role } : null,
  };
}

export async function loescheSitzung(db, hash) {
  await db.query('DELETE FROM sessions WHERE id = ?', [hash]);
}

/** Löscht alle Sitzungen eines Nutzers; liefert die Anzahl. */
export async function loescheAlleSitzungen(db, userId) {
  const [r] = await db.query('DELETE FROM sessions WHERE user_id = ?', [userId]);
  return r.affectedRows;
}

/** Abgelaufene Sitzungen entfernen (z. B. gelegentlich aus dem Plugin). */
export async function raeumeSitzungenAuf(db, jetzt = new Date()) {
  const [r] = await db.query('DELETE FROM sessions WHERE expires_at <= ? LIMIT 1000', [jetzt]);
  return r.affectedRows;
}
