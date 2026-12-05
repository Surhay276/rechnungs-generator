// Mahnungen (Phase G, Teil 4): Datenbank, Mahnstand, Versand und Job.
// Jede Abfrage ist auf company_id beschränkt. Festgeschriebene Spalten der Rechnung werden nie geändert,
// nur die Mahn-Spalten aus 006_pro.sql (dunning_level, last_dunning_at, dunning_paused); updated_at bleibt.
//
// Doppelte Mahnungen verhindert wie bei den Erinnerungen ein bedingtes UPDATE vor dem Senden („Anspruch“):
// Es zählt dunning_level hoch und setzt last_dunning_at nur, wenn die Stufe noch die erwartete ist, heute
// (Berliner Tag) noch keine Mahnung ging und kein anderer Lauf die Zeile inzwischen geändert hat.
// Schlägt der Versand fehl, wird der Anspruch zurückgenommen und der Fehler in mail_sends festgehalten;
// der Job versucht es dann frühestens am nächsten Tag wieder.
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion, jsonLesen, iso } from '../daten/repo.js';
import { einsetzen, PFADE_EINSTELLUNGEN, PFADE_RECHNUNG } from '../daten/assets.js';
import { anhaengen } from '../archiv/kette.js';
import { dateiLesen } from '../archiv/dateien.js';
import { erlaubt } from '../plus/tarif.js';
import { rechnungsDateien } from '../versand/dokumente.js';
import { adresseGueltig } from '../versand/index.js';
import { spracheAus, spracheFuerKunde } from '../versand/vorlagen.js';
import {
  berlinerTag, berlinerTagesanfang, erinnerungenLesen, hatZahlstatus, zahlstatusBerechnen,
} from '../zahlung/faelligkeit.js';
import { faelligkeitSetzen, rechnungsWerte } from '../zahlung/kern.js';
import { absenderName, empfaengerErmitteln, firmenDaten, versandSprache } from '../zahlung/erinnerung.js';
import { inStornierten, istStorniert, stornierteNummern } from '../zahlung/storno.js';
import { settingsFor } from '../../shared/lock.js';
import { isValidIsoDate } from '../../shared/dates.js';
import { kundenart } from './zinsen.js';
import { MAX_STUFE, mahnBetraege, mahnungAb, mahnungFaellig, mahnungenLesen } from './stufen.js';
import { mahnungsMail, mahnungVorlageText } from './vorlagen.js';
import { mahnungPdf } from './pdf.js';

/** Höchstens so viele Mahnungen (gesendet oder Fehler) je Lauf. */
export const MAX_JE_LAUF = 200;

const kuerzen = (s, n) => (s === null || s === undefined ? null : [...String(s)].slice(0, n).join(''));
const dateText = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ?? null);
const nichtGefunden = () => anfragefehler(404, 'not_found', 'Diese Rechnung gibt es nicht.');

/** Firma mit Einstellungen der App, der Plus- und der Pro-Funktionen. */
export async function firmaLesen(conn, companyId) {
  const [[z]] = await conn.query('SELECT id, name, plan, settings, plus_settings, pro_settings FROM companies WHERE id = ?', [companyId]);
  if (!z) return null;
  return {
    id: z.id, name: z.name, plan: z.plan,
    settings: jsonLesen(z.settings) ?? {}, plusSettings: jsonLesen(z.plus_settings) ?? {}, proSettings: jsonLesen(z.pro_settings) ?? {},
  };
}

/** Rechnung (nicht gelöscht) mit data. */
export async function rechnungLesen(conn, companyId, clientId) {
  const [[z]] = await conn.query('SELECT * FROM invoices WHERE company_id = ? AND client_id = ? AND deleted_at IS NULL', [companyId, clientId]);
  if (!z) return null;
  return { ...z, data: jsonLesen(z.data) };
}

/** Nicht gelöschte Zahlungen, älteste zuerst. */
export async function zahlungenLesen(conn, companyId, invoiceId) {
  const [zeilen] = await conn.query(
    `SELECT amount_cents, paid_on FROM invoice_payments WHERE company_id = ? AND invoice_id = ? AND deleted_at IS NULL
      ORDER BY paid_on, created_at, id`, [companyId, invoiceId]);
  return zeilen.map((z) => ({ datum: dateText(z.paid_on), betragCent: Number(z.amount_cents) }));
}

/** Verschickte Mahnungen einer Rechnung, älteste zuerst, mit Empfänger aus mail_sends. */
export async function mahnungenListe(conn, companyId, invoiceId) {
  const [zeilen] = await conn.query(
    `SELECT d.*, m.recipient, m.status AS mail_status FROM dunning_notices d
       LEFT JOIN mail_sends m ON m.id = d.mail_send_id AND m.company_id = d.company_id
      WHERE d.company_id = ? AND d.invoice_id = ? ORDER BY d.level, d.created_at, d.id`, [companyId, invoiceId]);
  return zeilen;
}

/** Eintrag einer verschickten Mahnung für die Oberfläche. */
export function mahnungAus(d) {
  return {
    id: d.id,
    stufe: Number(d.level),
    offenCents: Number(d.open_cents),
    zinsenCents: Number(d.interest_cents),
    satzBp: Number(d.interest_rate_bp) || null,
    zinsenVon: dateText(d.interest_from),
    zinsenBis: dateText(d.interest_to),
    pauschaleCents: Number(d.flat_fee_cents),
    gebuehrCents: Number(d.fee_cents),
    summeCents: Number(d.total_cents),
    zahlbarBis: dateText(d.pay_until),
    automatisch: Boolean(Number(d.automatic)),
    erstelltAm: iso(d.created_at),
    an: d.recipient ?? null,
  };
}

/**
 * Mahnstand einer Rechnung zum Zeitpunkt jetzt: Werte, Kundenart, verschickte Mahnungen,
 * Termin und Beträge der nächsten Stufe (null ab Stufe 3, ohne offenen Betrag oder wenn storniert).
 * storniert: schon bekannt (z. B. aus stornierteNummern), sonst wird nachgesehen.
 */
export async function mahnstand(conn, firma, z, { jetzt = new Date(), storniert } = {}) {
  const heute = berlinerTag(jetzt);
  const storniertJetzt = typeof storniert === 'boolean' ? storniert : await istStorniert(conn, firma.id, z);
  const werte = rechnungsWerte(z, z.data, firma.settings);
  const einstellungen = mahnungenLesen(firma.proSettings);
  const erinnerungen = erinnerungenLesen(firma.plusSettings);
  const art = kundenart(z.data, einstellungen.kundenart);
  const verlauf = await mahnungenListe(conn, firma.id, z.id);
  const zahlungen = await zahlungenLesen(conn, firma.id, z.id);
  const stufe = Number(z.dunning_level ?? 0);
  const letzteMahnungTag = z.last_dunning_at ? berlinerTag(z.last_dunning_at) : null;
  const ersteMahnungTag = verlauf.length ? berlinerTag(verlauf[0].created_at) : null;
  const status = zahlstatusBerechnen({
    kind: werte.kind, betragCent: werte.betragCent, bezahltCent: Number(z.paid_cents ?? 0), dueDate: werte.dueDate, heute, storniert: storniertJetzt,
  });
  const termin = {
    dueDate: werte.dueDate, stufe, letzteMahnungTag,
    erinnerungAnzahl: Number(z.reminder_count ?? 0),
    letzteErinnerungTag: z.last_reminder_at ? berlinerTag(z.last_reminder_at) : null,
    einstellungen, erinnerungen, heute,
  };
  const ab = mahnungAb(termin);
  const offen = status.offenCents > 0;
  const naechste = offen && stufe < MAX_STUFE && hatZahlstatus(werte.kind, werte.betragCent)
    ? mahnBetraege({
      stufe: stufe + 1, betragCent: werte.betragCent, zahlungen, dueDate: werte.dueDate, stichtag: heute,
      geschaeftskunde: art.geschaeftskunde, ersteMahnungTag, einstellungen,
    })
    : null;
  return {
    heute, werte, einstellungen, erinnerungen, art, verlauf, zahlungen, stufe, letzteMahnungTag, status,
    ab: naechste ? { ...ab, ab: ab.ab && ab.ab < heute ? heute : ab.ab } : null,
    faelligHeute: Boolean(naechste) && mahnungFaellig(termin),
    naechste,
  };
}

/** Kurzer Eintrag für GET /api/mahnungen. */
export function listenEintrag(z, m) {
  return {
    clientId: z.client_id,
    number: z.final_number ?? z.number,
    customerName: z.customer_name,
    currency: z.currency,
    dueDate: m.werte.dueDate,
    tageUeberfaellig: m.status.tageUeberfaellig,
    offenCents: m.status.offenCents,
    mahnstufe: m.stufe,
    letzteMahnung: iso(z.last_dunning_at),
    pausiert: Boolean(Number(z.dunning_paused)),
    gesendet: Boolean(z.sent_at),
    geschaeftskunde: m.art.geschaeftskunde,
    naechste: m.naechste ? {
      stufe: m.naechste.stufe,
      ab: m.ab?.ab ?? null,
      grund: m.ab?.grund ?? null,
      faelligHeute: m.faelligHeute,
      zinsen: m.naechste.zinsen,
      pauschale: m.naechste.pauschale,
      gebuehr: m.naechste.gebuehr,
      summe: m.naechste.summe,
    } : null,
  };
}

/** Ausführliche Antwort für GET /api/mahnungen/:clientId. */
export function detailAntwort(z, m) {
  return {
    clientId: z.client_id,
    number: z.final_number ?? z.number,
    currency: z.currency,
    dueDate: m.werte.dueDate,
    zahlstatus: m.status.zahlstatus,
    offenCents: m.status.offenCents,
    stufe: m.stufe,
    pausiert: Boolean(Number(z.dunning_paused)),
    geschaeftskunde: m.art.geschaeftskunde,
    kundenartGrund: m.art.grund,
    verlauf: m.verlauf.map(mahnungAus),
    naechste: m.naechste ? {
      stufe: m.naechste.stufe,
      offen: m.naechste.offen,
      zinsen: m.naechste.zinsen,
      satzBp: m.naechste.satzBp,
      zinsenVon: m.naechste.zinsenVon,
      zinsenBis: m.naechste.zinsenBis,
      perioden: m.naechste.perioden.map(({ von, bis, tage, basisBp, satzBp, zinsenCents, satzFehlt }) => ({ von, bis, tage, basisBp, satzBp, zinsenCents, satzFehlt })),
      satzFehlt: m.naechste.satzFehlt,
      pauschale: m.naechste.pauschale,
      gebuehr: m.naechste.gebuehr,
      summe: m.naechste.summe,
      zahlbarBis: m.naechste.zahlbarBis,
      ab: m.ab?.ab ?? null,
      grund: m.ab?.grund ?? null,
      faelligHeute: m.faelligHeute,
    } : null,
  };
}

/** Offene, überfällige, abgeschlossene Rechnungen mit Mahnstand. */
export async function mahnListe(pool, companyId, { jetzt = new Date() } = {}) {
  const firma = await firmaLesen(pool, companyId);
  if (!firma) throw nichtGefunden();
  const heute = berlinerTag(jetzt);
  const [zeilen] = await pool.query(
    `SELECT * FROM invoices WHERE company_id = ? AND status = 'erstellt' AND deleted_at IS NULL AND kind <> 'storno'
        AND payment_status <> 'bezahlt' AND (due_date IS NULL OR due_date < ?)
      ORDER BY due_date, id LIMIT 1000`, [companyId, heute]);
  const stornierte = zeilen.length ? await stornierteNummern(pool, companyId) : new Set();
  const rechnungen = [];
  for (const z of zeilen) {
    if (inStornierten(stornierte, z)) continue;
    z.data = jsonLesen(z.data);
    const m = await mahnstand(pool, firma, z, { jetzt, storniert: false });
    if (!z.due_date && m.werte.dueDate) await faelligkeitSetzen(pool, companyId, z.id, m.werte.dueDate);
    if (m.status.zahlstatus !== 'ueberfaellig') continue;
    rechnungen.push(listenEintrag(z, m));
  }
  return { rechnungen, einstellungen: mahnungenLesen(firma.proSettings) };
}

/** Rechnung samt Mahnstand laden (abgeschlossen), sonst 404 bzw. 409. */
export async function rechnungMitStand(pool, companyId, clientId, { jetzt = new Date() } = {}) {
  const firma = await firmaLesen(pool, companyId);
  if (!firma) throw nichtGefunden();
  const z = await rechnungLesen(pool, companyId, clientId);
  if (!z) throw nichtGefunden();
  if (z.status !== 'erstellt') throw anfragefehler(409, 'not_finalized', 'Die Rechnung ist noch ein Entwurf.');
  return { firma, z, m: await mahnstand(pool, firma, z, { jetzt }) };
}

/** Einstellungen speichern: nur $.mahnungen in companies.pro_settings, der Rest bleibt. */
export async function einstellungenSpeichern(pool, companyId, mahnungen) {
  const [r] = await pool.query(
    "UPDATE companies SET pro_settings = JSON_SET(COALESCE(pro_settings, JSON_OBJECT()), '$.mahnungen', JSON_EXTRACT(?, '$')) WHERE id = ?",
    [JSON.stringify(mahnungen), companyId]);
  if (r.affectedRows !== 1) throw anfragefehler(404, 'not_found', 'Die Firma wurde nicht gefunden.');
  return mahnungen;
}

/** Automatische Mahnungen für eine Rechnung pausieren oder fortsetzen. */
export async function pausieren(pool, { companyId, clientId, pausiert }) {
  const [r] = await pool.query(
    `UPDATE invoices SET dunning_paused = ?, updated_at = updated_at
      WHERE company_id = ? AND client_id = ? AND status = 'erstellt' AND deleted_at IS NULL`,
    [pausiert ? 1 : 0, companyId, clientId]);
  if (r.affectedRows !== 1) throw nichtGefunden();
}

// ---------- PDF ----------

/** Rechnung und Einstellungen mit eingesetztem Logo (wie beim Versand). */
async function mitLogo(pool, firma, z) {
  const settings = await einsetzen(pool, firma.id, firma.settings ?? {}, PFADE_EINSTELLUNGEN);
  const data = await einsetzen(pool, firma.id, z.data ?? {}, PFADE_RECHNUNG);
  return { data, settings };
}

/** Mahnungs-PDF für die nächste Stufe (Vorschau oder Versand). */
export async function pdfNaechste(pool, firma, z, m, { sprache, jetzt = new Date() } = {}) {
  if (m.status.zahlstatus === 'storniert') throw anfragefehler(409, 'invoice_cancelled', 'Diese Rechnung ist storniert. Dafür gibt es keine Mahnung.');
  if (!m.naechste) throw anfragefehler(409, 'no_next_level', 'Für diese Rechnung ist keine weitere Mahnung möglich.');
  const { data, settings } = await mitLogo(pool, firma, z);
  return mahnungPdf({
    data, settings: settingsFor(data, settings), stufe: m.naechste.stufe, sprache, datum: m.heute, faellig: m.werte.dueDate,
    vorigeMahnung: m.letzteMahnungTag, betraege: m.naechste, zeitpunkt: jetzt,
  });
}

/** PDF einer verschickten Mahnung, aus der Zeile und dem Protokolleintrag neu gesetzt (gleiche Werte). */
export async function pdfVerschickt(pool, companyId, clientId, noticeId) {
  const firma = await firmaLesen(pool, companyId);
  const z = firma && await rechnungLesen(pool, companyId, clientId);
  if (!z) throw nichtGefunden();
  const [[d]] = await pool.query('SELECT * FROM dunning_notices WHERE id = ? AND company_id = ? AND invoice_id = ?', [noticeId, companyId, z.id]);
  if (!d) throw anfragefehler(404, 'not_found', 'Diese Mahnung gibt es nicht.');
  const [protokoll] = await pool.query(
    "SELECT details FROM archive_log WHERE company_id = ? AND invoice_id = ? AND action = 'mahnung.versendet' ORDER BY seq", [companyId, z.id]);
  const details = protokoll.map((p) => jsonLesen(p.details)).find((x) => x?.noticeId === d.id) ?? null;
  const n = mahnungAus(d);
  const betraege = details?.betraege ?? {
    stufe: n.stufe, betrag: n.offenCents, bezahlt: 0, offen: n.offenCents, zinsen: n.zinsenCents, satzBp: n.satzBp,
    perioden: n.zinsenCents && n.zinsenVon ? [{ von: n.zinsenVon, bis: n.zinsenBis, tage: 0, satzBp: n.satzBp, zinsenCents: n.zinsenCents }] : [],
    pauschale: n.pauschaleCents, gebuehr: n.gebuehrCents, summe: n.summeCents, zahlbarBis: n.zahlbarBis, geschaeftskunde: n.pauschaleCents > 0,
  };
  const { data, settings } = await mitLogo(pool, firma, z);
  return mahnungPdf({
    data, settings: settingsFor(data, settings), stufe: n.stufe, sprache: details?.sprache ?? 'de',
    datum: details?.datum ?? berlinerTag(d.created_at), faellig: details?.faellig ?? dateText(z.due_date),
    vorigeMahnung: details?.vorigeMahnung ?? null, betraege, zeitpunkt: d.created_at,
  });
}

/** Rechnungs-PDF für den Anhang: Original aus dem Archiv, sonst neu erzeugt wie beim Versand. */
async function rechnungsPdf(pool, firma, z, log) {
  try {
    const original = await dateiLesen(pool, { companyId: firma.id, clientId: z.client_id, art: 'pdf' });
    if (original) return { bytes: original.bytes, dateiname: original.dateiname };
  } catch (err) {
    log?.warn?.(`Mahnung: PDF-Original nicht lesbar (${err?.message})`);
  }
  const { data, settings } = await mitLogo(pool, firma, z);
  const d = await rechnungsDateien(data, settings);
  return { bytes: d.pdf, dateiname: d.pdfName };
}

// ---------- Versand ----------

async function mailProtokoll(conn, { id, companyId, invoiceId, an, cc, betreff, status, fehler, messageId, automatisch, userId, jetzt }) {
  await conn.query(
    `INSERT INTO mail_sends (id, company_id, kind, invoice_id, recipient, cc, subject, status, error, message_id, automatic, created_by, created_at)
     VALUES (?, ?, 'mahnung', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, companyId, invoiceId, kuerzen(an, 320), kuerzen(cc, 320), kuerzen(betreff, 250), status,
      kuerzen(fehler, 500), kuerzen(messageId, 250), automatisch ? 1 : 0, userId ?? null, jetzt]);
}

/** Sprache der Mahnung: Angabe im Dialog, sonst Einstellung, sonst Sprache des letzten Versands, sonst nach Kundenland. */
async function mahnSprache(pool, companyId, z, m, sprache) {
  return spracheAus(sprache) ?? m.einstellungen.sprache ?? (await versandSprache(pool, companyId, z.id)) ?? spracheFuerKunde(z.data);
}

/** Werte für mahnungsMail und mahnungVorlageText (nächste Stufe). */
function mailWerte(firmaDaten, z, m, sprache) {
  return {
    sprache, stufe: m.naechste.stufe, firma: firmaDaten.name, nummer: z.final_number ?? z.number ?? '',
    datum: z.data?.date ?? dateText(z.issue_date), faellig: m.werte.dueDate, vorigeMahnung: m.letzteMahnungTag,
    betraege: m.naechste, waehrung: z.currency, bankverbindung: firmaDaten.bankverbindung,
  };
}

/**
 * Vorlage für den Mahnungs-Dialog: Empfänger, Sprache, Betreff und der Text der nächsten Stufe.
 * Der Dialog füllt damit das Nachrichtenfeld; unverändert gesendet ergibt das dieselbe Mail.
 * @returns {Promise<{ an: string, sprache: string, stufe: number, betreff: string, nachricht: string }>}
 */
export async function mahnungVorlage(pool, firma, z, m, { sprache = null } = {}) {
  if (!m.naechste) {
    throw anfragefehler(409, 'max_level', 'Für diese Rechnung ging schon die letzte Mahnung raus. Wende dich jetzt am besten an ein Inkassobüro oder das Mahngericht.');
  }
  const sp = await mahnSprache(pool, firma.id, z, m, sprache);
  const werte = mailWerte(firmenDaten(firma, z.data), z, m, sp);
  const mail = mahnungsMail(werte);
  const an = (await empfaengerErmitteln(pool, firma.id, z.id, z.data)) ?? '';
  return { an: adresseGueltig(an) ? an : '', sprache: sp, stufe: werte.stufe, betreff: mail.subject, nachricht: mahnungVorlageText(werte) };
}

/**
 * Schickt die nächste Mahnstufe für eine Rechnung (Zeile aus invoices mit data).
 * Prüft, was für jeden Weg gilt: abgeschlossen, offen, überfällig, Stufe < 3, Adresse, höchstens eine je Tag.
 * Termin, Pause, Tarif und „aktiv“ prüfen Job bzw. Route.
 * @returns {Promise<{ ergebnis: 'gesendet'|'fehler'|'uebersprungen', grund?: string, id?: string, an?: string, stufe?: number, noticeId?: string }>}
 */
export async function mahnungSenden(pool, mailer, { firma, z, jetzt = new Date(), automatisch, userId = null, log, an = null, nachricht = '', sprache = null }) {
  const companyId = firma.id;
  if (z.status !== 'erstellt') return { ergebnis: 'uebersprungen', grund: 'nicht_abgeschlossen' };
  const m = await mahnstand(pool, firma, z, { jetzt });
  if (!hatZahlstatus(m.werte.kind, m.werte.betragCent)) return { ergebnis: 'uebersprungen', grund: 'kein_zahlstatus' };
  if (m.status.zahlstatus === 'storniert') return { ergebnis: 'uebersprungen', grund: 'storniert' };
  if (m.status.offenCents <= 0 || z.payment_status === 'bezahlt') return { ergebnis: 'uebersprungen', grund: 'bezahlt' };
  if (m.status.zahlstatus !== 'ueberfaellig') return { ergebnis: 'uebersprungen', grund: 'nicht_ueberfaellig' };
  if (m.stufe >= MAX_STUFE || !m.naechste) return { ergebnis: 'uebersprungen', grund: 'max_stufe' };
  const empfaenger = an ?? await empfaengerErmitteln(pool, companyId, z.id, z.data);
  if (!empfaenger || !adresseGueltig(empfaenger)) return { ergebnis: 'uebersprungen', grund: 'keine_adresse' };
  if (!z.due_date && m.werte.dueDate) await faelligkeitSetzen(pool, companyId, z.id, m.werte.dueDate);

  // Anspruch: bedingtes UPDATE, gewinnt nur ein Lauf je Rechnung und Tag
  const tagesanfang = berlinerTagesanfang(m.heute);
  const vorher = { stufe: m.stufe, letzte: z.last_dunning_at ?? null };
  const [r] = await pool.query(
    `UPDATE invoices SET dunning_level = dunning_level + 1, last_dunning_at = ?, updated_at = updated_at
      WHERE id = ? AND company_id = ? AND status = 'erstellt' AND deleted_at IS NULL AND kind <> 'storno'
        AND payment_status <> 'bezahlt' AND dunning_level = ? AND dunning_level < ?
        AND (last_dunning_at IS NULL OR last_dunning_at < ?)
        ${automatisch ? 'AND dunning_paused = 0' : ''}
        AND NOT EXISTS (SELECT 1 FROM mail_sends m WHERE m.company_id = ? AND m.invoice_id = ? AND m.kind = 'mahnung'
                          AND m.created_at >= ?${automatisch ? '' : " AND m.status = 'gesendet'"})`,
    [jetzt, z.id, companyId, vorher.stufe, MAX_STUFE, tagesanfang, companyId, z.id, tagesanfang]);
  if (r.affectedRows !== 1) return { ergebnis: 'uebersprungen', grund: 'heute_schon' };

  const b = m.naechste;
  const stufe = b.stufe;
  const firmaDaten = firmenDaten(firma, z.data);
  const sp = await mahnSprache(pool, companyId, z, m, sprache);
  const id = ulid(jetzt.getTime());
  const noticeId = ulid(jetzt.getTime());
  const cc = m.einstellungen.kopieAnMich && firmaDaten.email && firmaDaten.email.toLowerCase() !== empfaenger.toLowerCase() ? firmaDaten.email : null;
  const nummer = z.final_number ?? z.number ?? '';
  let betreff = '';
  try {
    const mahnPdf = await pdfNaechste(pool, firma, z, m, { sprache: sp, jetzt });
    const rechnung = await rechnungsPdf(pool, firma, z, log);
    const mail = mahnungsMail({ ...mailWerte(firmaDaten, z, m, sp), nachricht });
    betreff = mail.subject;
    const antwort = await mailer.send({
      to: empfaenger, subject: mail.subject, text: mail.text, html: mail.html,
      cc: cc ?? undefined, replyTo: firmaDaten.email ?? undefined, fromName: absenderName(firmaDaten.name),
      attachments: [
        { filename: mahnPdf.dateiname, content: mahnPdf.pdf, contentType: 'application/pdf' },
        { filename: rechnung.dateiname, content: rechnung.bytes, contentType: 'application/pdf' },
      ],
    });
    await inTransaktion(pool, async (conn) => {
      await mailProtokoll(conn, {
        id, companyId, invoiceId: z.id, an: empfaenger, cc, betreff, status: 'gesendet', messageId: antwort?.messageId ?? null, automatisch, userId, jetzt,
      });
      await conn.query(
        `INSERT INTO dunning_notices (id, company_id, invoice_id, level, open_cents, interest_cents, interest_rate_bp, interest_from, interest_to,
           flat_fee_cents, fee_cents, total_cents, pay_until, mail_send_id, automatic, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [noticeId, companyId, z.id, stufe, b.offen, b.zinsen, b.satzBp ?? 0, b.zinsen > 0 ? b.zinsenVon : null, b.zinsen > 0 ? b.zinsenBis : null,
          b.pauschale, b.gebuehr, b.summe, b.zahlbarBis, id, automatisch ? 1 : 0, userId ?? null, jetzt]);
      await anhaengen(conn, {
        companyId, userId, action: 'mahnung.versendet', invoiceId: z.id, jetzt,
        details: {
          clientId: z.client_id, nummer, noticeId, stufe, an: empfaenger, cc, automatisch: Boolean(automatisch), mailId: id, sprache: sp,
          datum: m.heute, faellig: m.werte.dueDate, vorigeMahnung: m.letzteMahnungTag, kundenart: m.art.grund, betraege: b,
        },
      });
    });
    return { ergebnis: 'gesendet', id, an: empfaenger, stufe, noticeId };
  } catch (err) {
    const text = err?.message ?? String(err);
    log?.warn?.(`Mahnung für Rechnung ${nummer} fehlgeschlagen: ${text}`);
    await mailProtokoll(pool, {
      id, companyId, invoiceId: z.id, an: empfaenger, cc, betreff: betreff || `Mahnung ${nummer}`, status: 'fehler', fehler: text, automatisch, userId, jetzt,
    }).catch((e) => log?.error?.(`Mahnung: Fehler nicht protokolliert: ${e?.message}`));
    await pool.query(
      `UPDATE invoices SET dunning_level = ?, last_dunning_at = ?, updated_at = updated_at
        WHERE id = ? AND company_id = ? AND dunning_level = ?`,
      [vorher.stufe, vorher.letzte, z.id, companyId, vorher.stufe + 1]).catch((e) => log?.error?.(`Mahnung: Stufe nicht zurückgesetzt: ${e?.message}`));
    return { ergebnis: 'fehler', grund: text, id, an: empfaenger };
  }
}

/**
 * Manuell die nächste Stufe schicken (Route). Wirft Anfragefehler mit klarer Meldung.
 * @returns {Promise<{ id: string, an: string, stufe: number, noticeId: string }>}
 */
export async function mahnungJetzt(pool, mailer, { companyId, userId, clientId, an = null, nachricht = '', sprache = null, jetzt = new Date(), log }) {
  const firma = await firmaLesen(pool, companyId);
  const z = firma && await rechnungLesen(pool, companyId, clientId);
  if (!z) throw nichtGefunden();
  if (z.status !== 'erstellt') throw anfragefehler(409, 'not_finalized', 'Die Rechnung ist noch ein Entwurf.');
  const e = await mahnungSenden(pool, mailer, { firma, z, jetzt, automatisch: false, userId, log, an, nachricht, sprache });
  if (e.ergebnis === 'gesendet') return { id: e.id, an: e.an, stufe: e.stufe, noticeId: e.noticeId };
  if (e.ergebnis === 'fehler') throw anfragefehler(502, 'mail_failed', 'Die E-Mail konnte nicht gesendet werden. Versuch es später noch einmal.');
  const meldungen = {
    kein_zahlstatus: [409, 'no_payment_status', 'Für Stornorechnungen und Rechnungen ohne offenen Betrag gibt es keine Mahnung.'],
    bezahlt: [409, 'already_paid', 'Diese Rechnung ist schon vollständig bezahlt.'],
    storniert: [409, 'invoice_cancelled', 'Diese Rechnung ist storniert. Dafür geht keine Mahnung raus.'],
    nicht_ueberfaellig: [409, 'not_overdue', 'Diese Rechnung ist noch nicht überfällig. Mahnen kannst du erst nach der Fälligkeit.'],
    max_stufe: [409, 'max_level', 'Für diese Rechnung ging schon die letzte Mahnung raus. Wende dich jetzt am besten an ein Inkassobüro oder das Mahngericht.'],
    keine_adresse: [422, 'no_recipient', 'Für diese Rechnung kennen wir keine E-Mail-Adresse des Kunden. Trag sie beim Kunden ein oder gib sie hier an.'],
    heute_schon: [409, 'already_dunned_today', 'Heute ging schon eine Mahnung für diese Rechnung raus.'],
  };
  const [status, code, text] = meldungen[e.grund] ?? [409, 'not_possible', 'Die Mahnung ist gerade nicht möglich.'];
  throw anfragefehler(status, code, text);
}

/**
 * Job: automatische Mahnungen für alle Firmen mit aktiven Mahnungen und passendem Tarif.
 * Nur offene, überfällige, über Saldwell versendete (sent_at) Rechnungen, nicht pausiert, Stufe < 3.
 * Idempotent: höchstens eine Mahnung je Rechnung und Berliner Tag, auch bei parallelen Läufen.
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ jetzt?: Date, log?: object, mailer: { send: Function }, limit?: number, nurFirmen?: string[] }} o
 * @returns {Promise<{ gesendet: number, fehler: number, uebersprungen: number }>}
 */
export async function mahnungenLauf(pool, { jetzt = new Date(), log = console, mailer, limit = MAX_JE_LAUF, nurFirmen = null } = {}) {
  if (!mailer || typeof mailer.send !== 'function') throw new Error('mahnungenLauf braucht opts.mailer');
  const ergebnis = { gesendet: 0, fehler: 0, uebersprungen: 0 };
  const heute = berlinerTag(jetzt);
  const tagesanfang = berlinerTagesanfang(heute);
  const [firmen] = await pool.query(
    `SELECT id FROM companies WHERE pro_settings IS NOT NULL
        AND JSON_UNQUOTE(JSON_EXTRACT(pro_settings, '$.mahnungen.aktiv')) = 'true'
        ${Array.isArray(nurFirmen) ? 'AND id IN (?)' : ''}
      ORDER BY id`, Array.isArray(nurFirmen) ? [nurFirmen.length ? nurFirmen : ['']] : []);
  for (const { id: companyId } of firmen) {
    if (ergebnis.gesendet + ergebnis.fehler >= limit) break;
    try {
      const firma = await firmaLesen(pool, companyId);
      if (!firma || !mahnungenLesen(firma.proSettings).aktiv || !erlaubt(firma.plan, 'mahnungen')) continue;
      const [zeilen] = await pool.query(
        `SELECT * FROM invoices
          WHERE company_id = ? AND status = 'erstellt' AND deleted_at IS NULL AND kind <> 'storno'
            AND payment_status <> 'bezahlt' AND dunning_paused = 0 AND sent_at IS NOT NULL
            AND dunning_level < ? AND (due_date IS NULL OR due_date < ?)
            AND (last_dunning_at IS NULL OR last_dunning_at < ?)
          ORDER BY due_date, id LIMIT ?`,
        [companyId, MAX_STUFE, heute, tagesanfang, limit]);
      // Stornierte Rechnungen bekommen nie eine Mahnung
      const stornierte = zeilen.length ? await stornierteNummern(pool, companyId) : new Set();
      for (const z of zeilen) {
        if (ergebnis.gesendet + ergebnis.fehler >= limit) break;
        if (inStornierten(stornierte, z)) { ergebnis.uebersprungen++; continue; }
        try {
          z.data = jsonLesen(z.data);
          const m = await mahnstand(pool, firma, z, { jetzt, storniert: false });
          if (!m.faelligHeute || !isValidIsoDate(m.werte.dueDate)) { ergebnis.uebersprungen++; continue; }
          const e = await mahnungSenden(pool, mailer, { firma, z, jetzt, automatisch: true, log });
          ergebnis[e.ergebnis]++;
        } catch (err) {
          ergebnis.fehler++;
          log?.error?.(`Mahnungen: Rechnung ${z.id} fehlgeschlagen: ${err?.message}`);
        }
      }
    } catch (err) {
      ergebnis.fehler++;
      log?.error?.(`Mahnungen: Firma ${companyId} fehlgeschlagen: ${err?.message}`);
    }
  }
  return ergebnis;
}

/** Job für erstelleZeitplan (server/plus/zeitplan.js), mit gebundenem Mailer. */
export function mahnungenJob(mailer) {
  return { name: 'mahnungen', lauf: (pool, ctx = {}) => mahnungenLauf(pool, { ...ctx, mailer }) };
}
