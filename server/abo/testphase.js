// Zeitplan-Job der Testphase (Phase H, TP22; Vertrag: server/abo/README.md, Teil A).
// Läuft stündlich bzw. mit dem Zeitplan (server/plus/zeitplan.js) und ist idempotent:
//   1. Start: Inhaber ohne Testphase, ohne Abo und ohne festen Tarif bekommen die 30 Tage Plus
//      (nur mit TARIFE_DURCHSETZEN=1; deckt Konten ab, die vor dem Schalter angelegt wurden).
//   2. Hinweis: ab trial_ends_at − 7 Tage genau eine Mail (trial_reminded_at), nur mit Schalter.
//   3. Ablauf: nach Ende der Testphase den Tarif zurücksetzen (planAktualisieren), auch ohne Schalter.
import { TESTPHASE_HINWEIS_TAGE, TESTPHASE_PLAN } from './preise.js';
import { AKTIVE_STATUS, planAktualisieren, testphaseStarten } from './plan.js';
import { testphaseEndetMail } from './mails.js';
import { tarifeAktiv } from '../plus/tarif.js';

const TAG_MS = 864e5;
/** Höchstens so viele Personen je Schritt und Lauf (der nächste Lauf macht weiter). */
export const STAPEL = 500;

const OHNE_ABO = `NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = u.id AND s.status IS NOT NULL)`;
const AKTIVES_ABO = `EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = u.id
  AND s.status IN (${AKTIVE_STATUS.map((s) => `'${s}'`).join(', ')}))`;

/**
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ jetzt?: Date, log?: object, mailer?: { send: Function }|null, appOrigin?: string|null, env?: object,
 *   nur?: string[] }} ctx  nur: auf diese Personen beschränken (Tests mit gemeinsamer Datenbank)
 * @returns {Promise<{ gestartet: number, erinnert: number, abgelaufen: number, fehler: number }>}
 */
export async function testphaseLauf(pool, { jetzt = new Date(), log = console, mailer = null, appOrigin = null, env = process.env, nur = null } = {}) {
  const ergebnis = { gestartet: 0, erinnert: 0, abgelaufen: 0, fehler: 0 };
  const aktiv = tarifeAktiv(env);
  if (Array.isArray(nur) && nur.length === 0) return ergebnis;
  const filter = Array.isArray(nur) ? ' AND u.id IN (?)' : '';
  const mitFilter = (werte) => (Array.isArray(nur) ? [...werte.slice(0, -1), nur, werte.at(-1)] : werte);

  // 1. Testphase für bestehende Inhaber starten
  if (aktiv) {
    const [kandidaten] = await pool.query(
      `SELECT u.id FROM users u
        WHERE u.trial_ends_at IS NULL AND u.plan_manual IS NULL AND u.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM companies c WHERE c.owner_user_id = u.id)
          AND ${OHNE_ABO}${filter}
        ORDER BY u.id LIMIT ?`, mitFilter([STAPEL]));
    for (const { id } of kandidaten) {
      try {
        if ((await testphaseStarten(pool, id, jetzt, env)).gestartet) ergebnis.gestartet++;
      } catch (err) {
        ergebnis.fehler++;
        log.error?.(`Testphase: Start für ${id} fehlgeschlagen: ${err?.message}`);
      }
    }
  }

  // 2. Hinweis-Mail einmal ab 7 Tagen vor dem Ende
  if (aktiv && mailer && appOrigin) {
    const bis = new Date(jetzt.getTime() + TESTPHASE_HINWEIS_TAGE * TAG_MS);
    const [faellig] = await pool.query(
      `SELECT u.id, u.email, u.locale, u.trial_ends_at FROM users u
        WHERE u.trial_ends_at > ? AND u.trial_ends_at <= ? AND u.trial_reminded_at IS NULL
          AND u.plan_manual IS NULL AND u.deleted_at IS NULL AND u.email_verified_at IS NOT NULL
          AND NOT ${AKTIVES_ABO}${filter}
        ORDER BY u.trial_ends_at LIMIT ?`, mitFilter([jetzt, bis, STAPEL]));
    for (const u of faellig) {
      // Erst vormerken (bedingt), dann senden: zwei Läufe gleichzeitig schicken nicht doppelt
      const [r] = await pool.query(
        'UPDATE users SET trial_reminded_at = ? WHERE id = ? AND trial_reminded_at IS NULL', [jetzt, u.id]);
      if (!r.affectedRows) continue;
      try {
        await mailer.send({ to: u.email, ...testphaseEndetMail({ locale: u.locale, testEndetAm: u.trial_ends_at, appOrigin }) });
        ergebnis.erinnert++;
      } catch (err) {
        // Nicht verschickt: Vormerkung zurücknehmen, der nächste Lauf versucht es noch einmal
        await pool.query('UPDATE users SET trial_reminded_at = NULL WHERE id = ? AND trial_reminded_at = ?', [u.id, jetzt])
          .catch(() => {});
        ergebnis.fehler++;
        log.error?.(`Testphase: Hinweis an ${u.id} fehlgeschlagen: ${err?.message}`);
      }
    }
  }

  // 3. Abgelaufen: Firmen tragen noch den Tarif der Testphase, obwohl nichts anderes ihn trägt
  const [abgelaufen] = await pool.query(
    `SELECT DISTINCT u.id FROM users u JOIN companies c ON c.owner_user_id = u.id
      WHERE u.trial_ends_at <= ? AND u.plan_manual IS NULL AND c.plan = ?
        AND NOT ${AKTIVES_ABO}${filter}
      ORDER BY u.id LIMIT ?`, mitFilter([jetzt, TESTPHASE_PLAN, STAPEL]));
  for (const { id } of abgelaufen) {
    try {
      const plan = await planAktualisieren(pool, id, jetzt);
      if (plan !== TESTPHASE_PLAN) ergebnis.abgelaufen++;
    } catch (err) {
      ergebnis.fehler++;
      log.error?.(`Testphase: Ablauf für ${id} fehlgeschlagen: ${err?.message}`);
    }
  }

  if (ergebnis.gestartet || ergebnis.erinnert || ergebnis.abgelaufen || ergebnis.fehler) {
    log.info?.(`Testphase: ${JSON.stringify(ergebnis)}`);
  }
  return ergebnis;
}
