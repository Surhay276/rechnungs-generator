// Vorprüfung vor dem Abschluss im Editor (POST /api/rechnungen/vorpruefung): Monatsgrenze, Rechnungsnummer
// und bei Stornorechnungen der Bezug. Gleiche Regeln wie beim Festschreiben (rechnung-speichern.js,
// archiv/festschreiben.js, zahlung/storno.js), aber nur lesend: nichts wird gesperrt oder reserviert.
// Die Cloud-Brücke fragt hier, bevor die Gratis-App die Rechnung lokal abschließt und das PDF mit fester
// Nummer erzeugt. Beim Abschluss selbst prüft der Server alles noch einmal (gleichzeitige Geräte).
import { berlinerMonat, grenzeFuer, naechsterTarif } from './grenze.js';
import * as repo from './repo.js';
import { nummerVorschlag } from './rechnung-speichern.js';
import { NUMMER_MAX, nummerAus } from '../archiv/festschreiben.js';
import { stornoPruefen } from '../zahlung/storno.js';
import { upgradeUrlFuer } from '../plus/tarif.js';

/** Heutiges Datum in Berlin als YYYY-MM-DD (für den Nummernvorschlag). */
const heuteBerlin = (jetzt) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(jetzt);

/** Fehlercode zur Nummer wie beim Festschreiben: number_missing, number_too_long oder null. */
export function nummerFehler(nummer) {
  const n = nummerAus({ number: nummer });
  if (!n) return 'number_missing';
  if ([...n].length > NUMMER_MAX) return 'number_too_long';
  return null;
}

/**
 * Ist die Nummer schon an eine andere abgeschlossene Rechnung der Firma vergeben?
 * Wie der eindeutige Schlüssel uq_invoices_final_number (gleiche Sortierfolge, also ohne Rücksicht auf
 * Groß-/Kleinschreibung), dazu ältere abgeschlossene Rechnungen, die noch nicht festgeschrieben sind.
 */
export async function nummerBelegt(conn, { companyId, clientId, nummer }) {
  const [zeilen] = await conn.query(
    `SELECT client_id FROM invoices
      WHERE company_id = ? AND client_id <> ?
        AND (final_number = ? OR (final_number IS NULL AND status = 'erstellt' AND deleted_at IS NULL AND number = ?))
      LIMIT 1`,
    [companyId, clientId, nummer, nummer],
  );
  return zeilen.length > 0;
}

/**
 * @param {object} conn Pool oder Verbindung
 * @param {{ companyId: string, clientId: string, nummer: string, kind?: string, referenz?: string, jetzt?: Date }} p
 * @returns {Promise<{ plan, grenze, erstellt, verbleibend, grenzeOk, naechsterTarif, upgradeUrl,
 *   nummer, nummerFrei, nummerFehler, vorschlag, storno }>}
 */
export async function vorpruefung(conn, { companyId, clientId, nummer, kind = 'invoice', referenz = '', jetzt = new Date() }) {
  const firma = await repo.firmaLesen(conn, companyId);
  if (!firma) return null;
  const storno = kind === 'storno';

  // Monatsgrenze (Stornorechnungen zählen nicht mit, wie beim Abschluss)
  const grenze = grenzeFuer(firma.plan);
  const { von, bis } = berlinerMonat(jetzt);
  const erstellt = await repo.erstelltImZeitraum(conn, companyId, von, bis);
  const naechster = naechsterTarif(firma.plan);

  // Rechnungsnummer
  const fehler = nummerFehler(nummer);
  const n = fehler ? null : nummerAus({ number: nummer });
  const belegt = n ? await nummerBelegt(conn, { companyId, clientId, nummer: n }) : false;
  let vorschlag = null;
  if (belegt || fehler === 'number_missing') {
    const settings = repo.jsonLesen(firma.settings) ?? {};
    vorschlag = await nummerVorschlag(conn, { companyId, numberFormat: settings.numberFormat, isoDatum: heuteBerlin(jetzt) })
      .catch(() => null);
  }

  // Stornorechnung: Bezug wie beim Abschluss (abgeschlossene Rechnung, noch nicht storniert)
  let stornoErgebnis = null;
  if (storno) {
    try {
      await stornoPruefen(conn, companyId, { reference: { number: typeof referenz === 'string' ? referenz : '' } });
      stornoErgebnis = { ok: true, code: null, meldung: '' };
    } catch (err) {
      if (!err?.statusCode || err.statusCode >= 500) throw err;
      stornoErgebnis = { ok: false, code: err.code, meldung: err.message };
    }
  }

  return {
    plan: firma.plan,
    grenze,
    erstellt,
    verbleibend: Math.max(0, grenze - erstellt),
    grenzeOk: storno || erstellt < grenze,
    naechsterTarif: naechster,
    upgradeUrl: upgradeUrlFuer(naechster),
    nummer: n ?? '',
    nummerFrei: Boolean(n) && !belegt,
    nummerFehler: fehler,
    vorschlag,
    storno: stornoErgebnis,
  };
}
