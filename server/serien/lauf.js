// Job für wiederkehrende Rechnungen: legt für jede fällige Serie je Termin genau eine Rechnung an.
// recurring_runs ist die Sperre gegen Doppelungen: erst den Lauf eintragen (Primärschlüssel
// Serie + Termin), ER_DUP_ENTRY heißt "schon erledigt". Jeder Termin läuft in einer eigenen
// Transaktion; ein Fehler in einer Serie hält die anderen nicht auf.
import { randomUUID } from 'node:crypto';
import * as repo from '../daten/repo.js';
import { einsetzen, PFADE_EINSTELLUNGEN } from '../daten/assets.js';
import { rechnungSpeichern, nummerVorschlag } from '../daten/rechnung-speichern.js';
import { erlaubt } from '../plus/tarif.js';
import { heuteBerlin } from '../archiv/index.js';
import { finalizeInvoice, settingsFor } from '../../shared/lock.js';
import { validateInvoiceFields } from '../../shared/validate.js';
import { formatDate } from '../../shared/dates.js';
import { DEFAULT_NUMBER_FORMAT } from '../../shared/numbering.js';
import { designAus } from '../angebote/pdf.js';
import { emailPruefen } from '../angebote/email.js';
import { META, naechsterTermin, rechnungAusVorlage } from './termine.js';
import { serieFehlerMail } from '../mail/vorlagen.js';

/** Höchstens so viele Nachholtermine je Serie und Lauf. */
export const MAX_NACHHOLEN = 12;
const tag = (w) => (w instanceof Date ? w.toISOString().slice(0, 10) : w ?? null);
const kurz = (s) => [...String(s ?? '')].slice(0, 500).join('');

/** Serie lesen (mit Sperre in einer Transaktion). */
export async function serieLesen(conn, companyId, id, { sperren = false } = {}) {
  const [z] = await conn.query(
    `SELECT * FROM recurring_invoices WHERE id = ? AND company_id = ?${sperren ? ' FOR UPDATE' : ''}`, [id, companyId],
  );
  return z[0] ?? null;
}

/** Wunschtag aus der Vorlage (sonst Tag des nächsten Termins). */
export function wunschtagVon(serie) {
  const t = repo.jsonLesen(serie.data)?.[META]?.tag;
  return Number.isInteger(t) && t >= 1 && t <= 31 ? t : Number(tag(serie.next_date).slice(8, 10));
}

/**
 * Legt die Rechnung zu einem Termin an (in der laufenden Transaktion, Firma schon gesperrt).
 * modus 'entwurf' speichert einen Entwurf, sonst wird abgeschlossen und festgeschrieben.
 * Fehlen Pflichtangaben (shared/validate.js), wird nicht abgeschlossen: Die Rechnung bleibt ein
 * Entwurf, damit keine fehlerhafte Rechnung unveränderlich festgeschrieben und versendet wird.
 * @returns {Promise<{ clientId: string, entwurfGrund: string|null }>}
 */
export async function rechnungFuerTermin(conn, { serie, termin, firma, jetzt }) {
  const roh = repo.jsonLesen(firma.settings) ?? {};
  const clientId = randomUUID();
  // Nachgeholte Termine (Server war aus) bekommen das Datum des Laufs, nicht das vergangene Termindatum
  const heute = heuteBerlin(jetzt);
  const ausgestellt = heute > termin ? heute : termin;
  const nummer = await nummerVorschlag(conn, {
    companyId: serie.company_id, numberFormat: roh.numberFormat ?? DEFAULT_NUMBER_FORMAT, isoDatum: ausgestellt,
  });
  let data = rechnungAusVorlage(repo.jsonLesen(serie.data), {
    termin, intervall: serie.interval_unit, anzahl: serie.interval_count, clientId, nummer, jetztMs: jetzt.getTime(), ausgestellt,
  });
  let entwurfGrund = null;
  if (serie.mode !== 'entwurf') {
    // Abschließen wie in der App: Firmendaten (mit Logo), Kleinunternehmer und Design einfrieren
    const settings = (await einsetzen(conn, serie.company_id, roh, PFADE_EINSTELLUNGEN)) ?? {};
    const luecken = pflichtLuecken(data, settings, termin);
    if (luecken.length) entwurfGrund = luecken[0];
    else data = finalizeInvoice(data, settings, { design: designAus(settings), now: jetzt.getTime() });
  }
  await rechnungSpeichern(conn, { companyId: serie.company_id, userId: null, clientId, data, version: undefined, jetzt });
  return { clientId, entwurfGrund };
}

/** Fehlende Pflichtangaben als Texte (leer = alles da). Die Prüfung selbst steht in shared/validate.js. */
export function pflichtLuecken(data, settings, heute) {
  try {
    return validateInvoiceFields(data, settingsFor(data, settings), { today: heute }).map((f) => f.message).filter(Boolean);
  } catch {
    return ['Die Rechnung ließ sich nicht prüfen.'];
  }
}

/** Text für last_error, wenn eine Serienrechnung wegen fehlender Angaben ein Entwurf blieb. */
export const entwurfText = (termin, grund) =>
  `Die Rechnung vom ${formatDate(termin)} liegt als Entwurf bereit, weil etwas fehlt: ${grund} Ergänze es in der Rechnung und in der Serie.`;

/** Empfänger für den Versand: eingestellte Adresse oder die E-Mail des Kunden aus der Vorlage. */
export function empfaengerVon(serie) {
  return emailPruefen(serie.recipient ?? '') ?? emailPruefen(repo.jsonLesen(serie.data)?.customer?.email ?? '');
}

/**
 * Nach dem Abschluss per E-Mail verschicken (modus 'senden'). Fehler landen in last_error,
 * die Rechnung bleibt abgeschlossen.
 * @returns {Promise<string|null>} Fehlertext oder null
 */
export async function nachVersand(pool, { serie, termin, clientId, versenden, log }) {
  let fehler = null;
  const an = empfaengerVon(serie);
  if (typeof versenden !== 'function') {
    fehler = `Die Rechnung vom ${formatDate(termin)} ist abgeschlossen, aber der Versand per E-Mail ist gerade nicht eingerichtet. Schick sie bitte selbst.`;
  } else if (!an) {
    fehler = `Die Rechnung vom ${formatDate(termin)} ist abgeschlossen, aber es fehlt eine E-Mail-Adresse für den Versand.`;
  } else {
    try {
      await versenden({ companyId: serie.company_id, userId: null, clientId, an, automatisch: true });
    } catch (err) {
      log?.warn?.(`Serien: Versand für ${clientId} fehlgeschlagen: ${err?.message}`);
      const grund = err?.statusCode && err.statusCode < 500 && err.message ? ` ${err.message}` : '';
      fehler = `Die Rechnung vom ${formatDate(termin)} ist abgeschlossen, aber der Versand hat nicht geklappt.${grund}`;
    }
  }
  if (fehler) {
    await pool.query('UPDATE recurring_invoices SET last_error = ? WHERE id = ? AND company_id = ?',
      [kurz(fehler), serie.id, serie.company_id]);
    await pool.query('UPDATE recurring_runs SET error = ? WHERE recurring_id = ? AND run_date = ?',
      [kurz(fehler), serie.id, termin]);
  }
  return fehler;
}

/** Seite der Serien im Konto (Link in der Fehler-Mail). */
export const SERIEN_SEITE = '/konto/serien.html';

/**
 * Inhaber per Mail informieren, wenn eine Serie nicht wie geplant lief: einmal je Serie und Fehlerart
 * (recurring_invoices.error_mail_art, Migration 015). Das bedingte UPDATE ist der Anspruch: nur ein Lauf
 * schickt die Mail. Schlägt der Versand fehl, wird der Anspruch zurückgenommen (nächster Lauf versucht es neu).
 * Ohne Mailer oder ohne öffentliche Adresse passiert nichts. Fehler hier halten den Lauf nie auf.
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ id: string, companyId: string, art: 'entwurf'|'versand'|'erstellen', text: string|null,
 *   mailer?: { send: Function }|null, appOrigin?: string|null, log?: object }} o
 * @returns {Promise<boolean>} true, wenn eine Mail ging
 */
export async function fehlerMelden(pool, { id, companyId, art, text, mailer, appOrigin, log }) {
  if (!mailer || typeof mailer.send !== 'function' || !appOrigin) return false;
  try {
    const [[z]] = await pool.query(
      `SELECT r.name, r.error_mail_art, u.email, u.locale FROM recurring_invoices r
         JOIN companies c ON c.id = r.company_id JOIN users u ON u.id = c.owner_user_id
        WHERE r.id = ? AND r.company_id = ? AND u.deleted_at IS NULL`, [id, companyId]);
    if (!z?.email || z.error_mail_art === art) return false;
    const [r] = await pool.query(
      'UPDATE recurring_invoices SET error_mail_art = ? WHERE id = ? AND company_id = ? AND (error_mail_art IS NULL OR error_mail_art <> ?)',
      [art, id, companyId, art]);
    if (r.affectedRows !== 1) return false;
    try {
      await mailer.send({
        to: z.email,
        ...serieFehlerMail({ locale: z.locale, link: `${appOrigin}${SERIEN_SEITE}`, serie: z.name, art, text }),
      });
      return true;
    } catch (err) {
      log?.warn?.(`Serien: Fehler-Mail für Serie ${id} nicht gesendet: ${err?.message}`);
      await pool.query('UPDATE recurring_invoices SET error_mail_art = ? WHERE id = ? AND error_mail_art = ?',
        [z.error_mail_art ?? null, id, art]).catch(() => {});
      return false;
    }
  } catch (err) {
    log?.warn?.(`Serien: Fehler-Mail für Serie ${id} übersprungen: ${err?.message}`);
    return false;
  }
}

/** Nach einem Lauf ohne Fehler: die nächste Störung bekommt wieder eine Mail. */
async function fehlerVorbei(pool, id) {
  await pool.query('UPDATE recurring_invoices SET error_mail_art = NULL WHERE id = ? AND error_mail_art IS NOT NULL', [id])
    .catch(() => { /* Migration 015 fehlt: dann eben ohne */ });
}

/**
 * Einen fälligen Termin einer Serie abarbeiten (eigene Transaktion).
 * @returns {Promise<{ ende: true } | { schonErledigt: true } | { erstellt: string, serie, termin } | { fehler: string }>}
 */
async function einTermin(pool, { id, companyId, heute, jetzt }) {
  return repo.inTransaktion(pool, async (conn) => {
    // Erst die Firma, dann die Serie sperren (gleiche Reihenfolge wie beim Speichern einer Rechnung)
    const firma = await repo.firmaLesen(conn, companyId, { sperren: true });
    const serie = await serieLesen(conn, companyId, id, { sperren: true });
    if (!firma || !serie || !serie.active || serie.deleted_at || tag(serie.next_date) > heute) return { ende: true };
    const termin = tag(serie.next_date);
    const ende = tag(serie.end_date);
    if (ende && termin > ende) {
      await conn.query('UPDATE recurring_invoices SET active = 0 WHERE id = ?', [id]);
      return { ende: true };
    }
    const naechster = naechsterTermin(termin, {
      intervall: serie.interval_unit, anzahl: serie.interval_count, wunschtag: wunschtagVon(serie),
    });
    const aktiv = ende && naechster > ende ? 0 : 1;
    try {
      await conn.query(
        "INSERT INTO recurring_runs (recurring_id, run_date, company_id, status, created_at) VALUES (?, ?, ?, 'erstellt', ?)",
        [id, termin, companyId, jetzt],
      );
    } catch (err) {
      if (err?.code !== 'ER_DUP_ENTRY') throw err;
      // Schon erledigt (z. B. per "Jetzt erstellen"): nur weiterschalten
      await conn.query('UPDATE recurring_invoices SET next_date = ?, active = ? WHERE id = ?', [naechster, aktiv, id]);
      return { schonErledigt: true };
    }
    await conn.query('SAVEPOINT serie_rechnung');
    let clientId;
    let entwurfGrund;
    try {
      ({ clientId, entwurfGrund } = await rechnungFuerTermin(conn, { serie, termin, firma, jetzt }));
    } catch (err) {
      // Anfragefehler (Grenze erreicht, Nummer vergeben, ...): Termin als Fehler vermerken und weiterschalten.
      // Andere Fehler (Datenbank weg) brechen ab, der Termin kommt beim nächsten Lauf wieder.
      if (!(err?.statusCode >= 400 && err.statusCode < 500)) throw err;
      await conn.query('ROLLBACK TO SAVEPOINT serie_rechnung');
      const text = kurz(`Die Rechnung für den ${formatDate(termin)} wurde nicht erstellt: ${err.message}`);
      await conn.query("UPDATE recurring_runs SET status = 'fehler', error = ? WHERE recurring_id = ? AND run_date = ?", [text, id, termin]);
      await conn.query(
        'UPDATE recurring_invoices SET next_date = ?, active = ?, last_run_at = ?, last_error = ? WHERE id = ?',
        [naechster, aktiv, jetzt, text, id],
      );
      return { fehler: text, termin };
    }
    const hinweis = entwurfGrund ? kurz(entwurfText(termin, entwurfGrund)) : null;
    await conn.query('UPDATE recurring_runs SET invoice_client_id = ?, error = ? WHERE recurring_id = ? AND run_date = ?',
      [clientId, hinweis, id, termin]);
    await conn.query(
      `UPDATE recurring_invoices SET next_date = ?, active = ?, run_count = run_count + 1, last_run_at = ?, last_error = ?
        WHERE id = ?`,
      [naechster, aktiv, jetzt, hinweis, id],
    );
    return { erstellt: clientId, serie, termin, entwurf: Boolean(entwurfGrund), hinweis };
  });
}

/**
 * Alle fälligen Serien abarbeiten. Idempotent: ein zweiter Lauf am selben Tag erzeugt nichts.
 * @param {import('mysql2/promise').Pool} pool
 * Läuft eine Serie nicht wie geplant (Entwurf statt Abschluss, Versand gescheitert, nicht erstellt), bekommt der
 * Inhaber einmal je Serie und Fehlerart eine Mail (fehlerMelden, braucht mailer und appOrigin).
 * @param {{ jetzt?: Date, log?: object, versenden?: (o: { companyId, userId, clientId, an, automatisch }) => Promise<unknown>,
 *   mailer?: { send: Function }|null, appOrigin?: string|null }} [opts]
 * @returns {Promise<{ erstellt: number, fehler: number }>}
 */
export async function serienLauf(pool, {
  jetzt = new Date(), log = console, versenden, nurFirmen = null, mailer = null, appOrigin = null,
} = {}) {
  const heute = heuteBerlin(jetzt);
  // nurFirmen: nur diese Firmen (Tests, damit parallele Testdateien sich nicht stören)
  const filter = Array.isArray(nurFirmen) ? ' AND r.company_id IN (?)' : '';
  const [faellig] = await pool.query(
    `SELECT r.id, r.company_id, c.plan FROM recurring_invoices r JOIN companies c ON c.id = r.company_id
      WHERE r.active = 1 AND r.deleted_at IS NULL AND r.next_date <= ?${filter}
      ORDER BY r.next_date, r.id LIMIT 1000`,
    filter ? [heute, nurFirmen.length ? nurFirmen : ['']] : [heute],
  );
  let erstellt = 0;
  let fehler = 0;
  for (const s of faellig) {
    if (!erlaubt(s.plan, 'serien')) continue; // Tarif ohne Serien: überspringen
    try {
      for (let i = 0; i < MAX_NACHHOLEN; i++) {
        const r = await einTermin(pool, { id: s.id, companyId: s.company_id, heute, jetzt });
        if (r.ende) break;
        if (r.schonErledigt) continue;
        const melde = (art, text) => fehlerMelden(pool, { id: s.id, companyId: s.company_id, art, text, mailer, appOrigin, log });
        if (r.fehler) { fehler++; await melde('erstellen', r.fehler); break; }
        erstellt++;
        if (r.entwurf) { fehler++; await melde('entwurf', r.hinweis); continue; }
        if (r.serie.mode === 'senden') {
          const f = await nachVersand(pool, { serie: r.serie, termin: r.termin, clientId: r.erstellt, versenden, log });
          if (f) { fehler++; await melde('versand', f); continue; }
        }
        await fehlerVorbei(pool, s.id);
      }
    } catch (err) {
      fehler++;
      log?.error?.(`Serien: Serie ${s.id} fehlgeschlagen: ${err?.message}`);
    }
  }
  return { erstellt, fehler };
}
