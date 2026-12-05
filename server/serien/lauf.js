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
      return { fehler: text };
    }
    const hinweis = entwurfGrund ? kurz(entwurfText(termin, entwurfGrund)) : null;
    await conn.query('UPDATE recurring_runs SET invoice_client_id = ?, error = ? WHERE recurring_id = ? AND run_date = ?',
      [clientId, hinweis, id, termin]);
    await conn.query(
      `UPDATE recurring_invoices SET next_date = ?, active = ?, run_count = run_count + 1, last_run_at = ?, last_error = ?
        WHERE id = ?`,
      [naechster, aktiv, jetzt, hinweis, id],
    );
    return { erstellt: clientId, serie, termin, entwurf: Boolean(entwurfGrund) };
  });
}

/**
 * Alle fälligen Serien abarbeiten. Idempotent: ein zweiter Lauf am selben Tag erzeugt nichts.
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ jetzt?: Date, log?: object, versenden?: (o: { companyId, userId, clientId, an, automatisch }) => Promise<unknown> }} [opts]
 * @returns {Promise<{ erstellt: number, fehler: number }>}
 */
export async function serienLauf(pool, { jetzt = new Date(), log = console, versenden, nurFirmen = null } = {}) {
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
        if (r.fehler) { fehler++; break; }
        erstellt++;
        if (r.entwurf) fehler++;
        else if (r.serie.mode === 'senden') {
          const f = await nachVersand(pool, { serie: r.serie, termin: r.termin, clientId: r.erstellt, versenden, log });
          if (f) fehler++;
        }
      }
    } catch (err) {
      fehler++;
      log?.error?.(`Serien: Serie ${s.id} fehlgeschlagen: ${err?.message}`);
    }
  }
  return { erstellt, fehler };
}
