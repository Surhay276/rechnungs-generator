// Erster Besuch der Übersicht nach der Registrierung: zuerst die Einrichtung (/konto/willkommen.html).
// Serverseitig, damit die Übersicht nicht erst aufblitzt. Greift nur bei GET /konto/ bzw. /konto/index.html,
// nur mit gültiger Sitzung, bestätigter E-Mail und als Inhaber (Steuerberater und Mitarbeiter richten nichts ein,
// wie in konto/js/willkommen.js),
// und nur, solange die Einrichtung nie geöffnet wurde und die Mindestangaben fehlen (sollZurEinrichtung).
// Fehler beim Lesen: keine Umleitung, die Übersicht zeigt dann ihre Einrichtungs-Karte.
import { jsonLesen } from '../daten/repo.js';
import { aendere, sollZurEinrichtung } from './schritte.js';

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
 * onRequest-Hook. Muss vor dem Ausliefern der Konto-Seiten laufen (server/konto-seiten.js).
 * @param {import('mysql2/promise').Pool} pool
 */
export function einrichtungUmleitung(pool) {
  return async function zurEinrichtung(request, reply) {
    if (!istUebersicht(request) || !darfEinrichten(request.konto)) return;
    let ziel = false;
    try {
      const [[nutzer]] = await pool.query('SELECT onboarding FROM users WHERE id = ?', [request.konto.user.id]);
      const gespeichert = jsonLesen(nutzer?.onboarding ?? null);
      // Schon ein Stand gespeichert (geöffnet, ausgeblendet, gewählt): ohne zweite Abfrage weiter zur Übersicht
      if (gespeichert !== null && typeof gespeichert === 'object') return;
      const [[firma]] = await pool.query('SELECT settings FROM companies WHERE id = ?', [request.konto.company.id]);
      ziel = sollZurEinrichtung({ gespeichert, settings: jsonLesen(firma?.settings ?? null) });
      // Nur einmal: schon beim Umleiten merken, damit „Später einrichten“ (oder ein Fehler auf der Seite)
      // nie im Kreis führt. Nur setzen, solange noch nichts gespeichert ist.
      if (ziel) {
        await pool.query('UPDATE users SET onboarding = ? WHERE id = ? AND onboarding IS NULL',
          [JSON.stringify(aendere(null, { gestartet: true })), request.konto.user.id]);
      }
    } catch (err) {
      request.log.warn({ err }, 'einrichtung: Umleitung übersprungen');
      return;
    }
    if (!ziel) return;
    reply.header('Cache-Control', 'no-store');
    reply.header('Vary', 'Cookie');
    await reply.redirect(EINRICHTUNG, 302);
    return reply;
  };
}
