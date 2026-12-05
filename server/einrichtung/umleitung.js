// Übersicht nach der Registrierung und nach „Firma anlegen“: zuerst die Einrichtung (/konto/willkommen.html).
// Serverseitig, damit die Übersicht nicht erst aufblitzt. Greift nur bei GET /konto/ bzw. /konto/index.html,
// nur mit gültiger Sitzung, bestätigter E-Mail und als Inhaber der aktiven Firma (Steuerberater und Mitarbeiter
// richten nichts ein, wie in konto/js/willkommen.js), und nur, solange die Einrichtung für diese Firma nie
// geöffnet wurde (companies.einrichtung_gesehen_at, Migration 015) und ihre Mindestangaben fehlen
// (sollZurEinrichtung). „Später“ gilt so je Firma: jede Firma führt höchstens einmal hierher.
// Fehler beim Lesen: keine Umleitung, die Übersicht zeigt dann ihre Einrichtungs-Karte.
import { jsonLesen } from '../daten/repo.js';
import { aendere, einrichtungsZiel, sollZurEinrichtung } from './schritte.js';

export const EINRICHTUNG = '/konto/willkommen.html';

/** Ist das ein Aufruf der Übersicht? Query ist erlaubt (z. B. ?neu=1 nach der Anmeldung). */
export function istUebersicht(request) {
  if (request.method !== 'GET') return false;
  const pfad = String(request.url ?? '').split('?')[0];
  return pfad === '/konto/' || pfad === '/konto/index.html';
}

/** Kommt diese Person überhaupt für die Einrichtung in Frage? */
export function darfEinrichten(konto) {
  return Boolean(konto?.user?.id && konto.user.emailVerified && konto.company?.id && konto.company.role === 'owner');
}

/**
 * Merkt, dass die Einrichtung dieser Firma geöffnet wurde (nur beim ersten Mal, bedingtes UPDATE).
 * @param {import('mysql2/promise').Pool} db
 */
export async function firmaGesehen(db, companyId, jetzt = new Date()) {
  await db.query('UPDATE companies SET einrichtung_gesehen_at = ? WHERE id = ? AND einrichtung_gesehen_at IS NULL',
    [jetzt, companyId]);
}

/**
 * onRequest-Hook. Muss vor dem Ausliefern der Konto-Seiten laufen (server/konto-seiten.js).
 * @param {import('mysql2/promise').Pool} pool
 */
export function einrichtungUmleitung(pool) {
  return async function zurEinrichtung(request, reply) {
    if (!istUebersicht(request) || !darfEinrichten(request.konto)) return;
    let ziel = null;
    try {
      const { user, company } = request.konto;
      const [[z]] = await pool.query(
        `SELECT u.onboarding, c.settings, c.einrichtung_gesehen_at FROM users u JOIN companies c ON c.id = ?
          WHERE u.id = ?`, [company.id, user.id]);
      if (!z || z.einrichtung_gesehen_at) return;
      const gespeichert = jsonLesen(z.onboarding ?? null);
      if (!sollZurEinrichtung({ gespeichert, settings: jsonLesen(z.settings ?? null), gesehen: false })) return;
      ziel = einrichtungsZiel(gespeichert, EINRICHTUNG);
      // Nur einmal je Firma: schon beim Umleiten merken, damit „Später einrichten“ (oder ein Fehler auf der
      // Seite) nie im Kreis führt. Beim ersten Mal auch den Stand der Person (wie bisher).
      await firmaGesehen(pool, company.id);
      if (gespeichert === null || typeof gespeichert !== 'object') {
        await pool.query('UPDATE users SET onboarding = ? WHERE id = ? AND onboarding IS NULL',
          [JSON.stringify(aendere(null, { gestartet: true })), user.id]);
      }
    } catch (err) {
      request.log.warn({ err }, 'einrichtung: Umleitung übersprungen');
      return;
    }
    if (!ziel) return;
    reply.header('Cache-Control', 'no-store');
    reply.header('Vary', 'Cookie');
    await reply.redirect(ziel, 302);
    return reply;
  };
}
