// Sitzungen in der Tabelle sessions. Gespeichert wird nur der SHA-256 des Tokens.
import { neuerToken, sha256 } from '../lib/ids.js';

export const SITZUNG_DAUER_MS = 30 * 24 * 60 * 60 * 1000; // 30 Tage, gleitend
export const LAST_SEEN_INTERVALL_MS = 10 * 60 * 1000; // höchstens alle 10 Minuten schreiben

/**
 * users.pending_email nur, solange ein gültiger Link zur Änderung offen ist (sonst NULL). Das Aufräumen
 * (aufraeumen.js) leert abgelaufene Werte nur alle paar Stunden. Ein Platzhalter: jetzt. Tabelle als u.
 */
export const PENDING_EMAIL_SQL = `CASE WHEN u.pending_email IS NOT NULL AND EXISTS (
    SELECT 1 FROM email_tokens pt WHERE pt.user_id = u.id AND pt.purpose = 'email_change'
       AND pt.used_at IS NULL AND pt.expires_at > ?) THEN u.pending_email END`;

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
  // Sitzung und Firmen gleichzeitig lesen (eine Wartezeit auf die Datenbank statt zwei, bei jeder API-Anfrage)
  const [[zeilen], firmen] = await Promise.all([
    db.query(
      `SELECT s.expires_at, s.last_seen_at, s.active_company_id, u.id, u.email, u.name, ${PENDING_EMAIL_SQL} AS pending_email,
              u.locale, u.email_verified_at, u.deleted_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id = ?`,
      [jetzt, hash],
    ),
    ladeFirmenZurSitzung(db, hash),
  ]);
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
  const konto = await ladeKonto(db, z, z.active_company_id, firmen);
  // Gewählte Firma nicht mehr erreichbar (Person entfernt): Wahl vergessen, es gilt die erste
  if (z.active_company_id && konto.company?.id !== z.active_company_id) {
    await db.query('UPDATE sessions SET active_company_id = NULL WHERE id = ?', [hash]);
  }
  return { hash, konto, erneuert };
}

/** Rechte je Rolle (owner | member | accountant); ohne Firma alles aus. */
export function rechteFuer(role) {
  return {
    schreiben: role === 'owner' || role === 'member',
    teamVerwalten: role === 'owner',
    exportieren: role === 'owner' || role === 'member' || role === 'accountant',
  };
}

/** Alle Firmen einer Person: [{ id, name, plan, role }], Inhaber zuerst, dann nach Beitritt. */
export async function ladeFirmen(db, userId) {
  const [zeilen] = await db.query(
    `SELECT c.id, c.name, c.plan, m.role
       FROM company_members m JOIN companies c ON c.id = m.company_id
      WHERE m.user_id = ?
      ORDER BY (m.role = 'owner') DESC, m.created_at ASC, c.id ASC`,
    [userId],
  );
  return zeilen.map((f) => ({ id: f.id, name: f.name, plan: f.plan, role: f.role }));
}

/** Wie ladeFirmen, aber über den Hash der Sitzung (läuft parallel zum Lesen der Sitzung). */
async function ladeFirmenZurSitzung(db, hash) {
  const [zeilen] = await db.query(
    `SELECT c.id, c.name, c.plan, m.role
       FROM sessions s
       JOIN company_members m ON m.user_id = s.user_id
       JOIN companies c ON c.id = m.company_id
      WHERE s.id = ?
      ORDER BY (m.role = 'owner') DESC, m.created_at ASC, c.id ASC`,
    [hash],
  );
  return zeilen.map((f) => ({ id: f.id, name: f.name, plan: f.plan, role: f.role }));
}

/**
 * Baut request.konto aus einer users-Zeile (id, email, locale, email_verified_at, name, pending_email).
 * Fehlen name oder pending_email in der Zeile (ältere Abfragen), liest ladeKonto sie nach.
 * aktiveFirmaId: in der Sitzung gewählte Firma (sessions.active_company_id). Ist sie nicht
 * (mehr) unter den Firmen der Person, gilt die erste (Inhaber zuerst).
 * vorgeladen: Firmen, wenn schon gelesen (ladeSitzung).
 * Ergebnis: { user, company: { id, name, plan, role } | null, firmen: [...], rechte: { schreiben, teamVerwalten, exportieren } }
 */
export async function ladeKonto(db, user, aktiveFirmaId = null, vorgeladen = null) {
  const [firmen, extra] = await Promise.all([
    vorgeladen ?? ladeFirmen(db, user.id),
    'name' in user && 'pending_email' in user ? user : ladeKontodaten(db, user.id),
  ]);
  const f = (aktiveFirmaId && firmen.find((x) => x.id === aktiveFirmaId)) || firmen[0] || null;
  return {
    user: {
      id: user.id, email: user.email, locale: user.locale, emailVerified: Boolean(user.email_verified_at),
      name: extra.name ?? null, emailAusstehend: extra.pending_email ?? null,
    },
    company: f ? { ...f } : null,
    firmen,
    rechte: rechteFuer(f?.role ?? null),
  };
}

async function ladeKontodaten(db, userId) {
  const [zeilen] = await db.query(`SELECT u.name, ${PENDING_EMAIL_SQL} AS pending_email FROM users u WHERE u.id = ?`,
    [new Date(), userId]);
  return zeilen[0] ?? {};
}

/** Wählt die Firma für eine Sitzung (hash = SHA-256 des Tokens). Prüft die Mitgliedschaft nicht. */
export async function setzeAktiveFirma(db, hash, companyId) {
  await db.query('UPDATE sessions SET active_company_id = ? WHERE id = ?', [companyId ?? null, hash]);
}

/** Nimmt eine Firma aus allen Sitzungen einer Person (z. B. nach dem Entfernen aus dem Team). */
export async function entferneAktiveFirma(db, userId, companyId) {
  const [r] = await db.query('UPDATE sessions SET active_company_id = NULL WHERE user_id = ? AND active_company_id = ?',
    [userId, companyId]);
  return r.affectedRows;
}

export async function loescheSitzung(db, hash) {
  await db.query('DELETE FROM sessions WHERE id = ?', [hash]);
}

/** Löscht alle Sitzungen eines Nutzers; liefert die Anzahl. */
export async function loescheAlleSitzungen(db, userId) {
  const [r] = await db.query('DELETE FROM sessions WHERE user_id = ?', [userId]);
  return r.affectedRows;
}

/** Löscht alle Sitzungen eines Nutzers außer der aktuellen (hash = SHA-256 des Tokens); liefert die Anzahl. */
export async function loescheAndereSitzungen(db, userId, hash) {
  const [r] = await db.query('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [userId, hash]);
  return r.affectedRows;
}

/** Abgelaufene Sitzungen entfernen (z. B. gelegentlich aus dem Plugin). */
export async function raeumeSitzungenAuf(db, jetzt = new Date()) {
  const [r] = await db.query('DELETE FROM sessions WHERE expires_at <= ? LIMIT 1000', [jetzt]);
  return r.affectedRows;
}
