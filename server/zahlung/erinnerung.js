// Zahlungserinnerungen (TP18): eine Erinnerung senden und der tägliche Job.
// Doppelte Erinnerungen verhindert ein bedingtes UPDATE vor dem Senden („Anspruch“):
// Es zählt reminder_count hoch und setzt last_reminder_at nur, wenn heute (Berliner Tag)
// noch keine Erinnerung ging und kein anderer Lauf die Zeile inzwischen geändert hat.
// Schlägt der Versand fehl, wird der Anspruch zurückgenommen und der Fehler in mail_sends
// festgehalten; der Job versucht es dann frühestens am nächsten Tag wieder.
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion, jsonLesen } from '../daten/repo.js';
import { anhaengen } from '../archiv/kette.js';
import { dateiLesen } from '../archiv/dateien.js';
import { erlaubt } from '../plus/tarif.js';
import { addDays } from '../../shared/dates.js';
import {
  berlinerTag, berlinerTagesanfang, erinnerungFaellig, erinnerungenLesen, hatZahlstatus,
} from './faelligkeit.js';
import { firmaLesen, faelligkeitSetzen, rechnungsWerte } from './kern.js';
import { inStornierten, istStorniert, stornierteNummern } from './storno.js';
import { erinnerungsMail, SPRACHEN } from './vorlagen.js';

/** Höchstens so viele Erinnerungen (gesendet oder Fehler) je Lauf. */
export const MAX_JE_LAUF = 200;
/** Manuell höchstens so viele Erinnerungen je Rechnung (Schutz vor Versehen). */
export const MAX_MANUELL = 10;

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
const emailOk = (a) => typeof a === 'string' && a.length <= 320 && EMAIL.test(a.trim());
const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const kuerzen = (s, n) => (s === null || s === undefined ? null : [...String(s)].slice(0, n).join(''));

/** Empfänger: letzte erfolgreiche Rechnungs-Mail dieser Rechnung, sonst E-Mail des Kunden aus den Daten. */
export async function empfaengerErmitteln(conn, companyId, invoiceId, data) {
  const [[m]] = await conn.query(
    `SELECT recipient FROM mail_sends WHERE company_id = ? AND invoice_id = ? AND kind = 'rechnung' AND status = 'gesendet'
      ORDER BY created_at DESC, id DESC LIMIT 1`, [companyId, invoiceId]);
  if (m && emailOk(m.recipient)) return m.recipient.trim();
  const k = data?.customer?.email;
  return emailOk(k) ? k.trim() : null;
}

/** Sprache der letzten Versand-Mail (Protokoll 'rechnung.versendet', details.sprache), sonst null. */
export async function versandSprache(conn, companyId, invoiceId) {
  const [[z]] = await conn.query(
    `SELECT details FROM archive_log WHERE company_id = ? AND invoice_id = ? AND action = 'rechnung.versendet'
      ORDER BY seq DESC LIMIT 1`, [companyId, invoiceId]);
  if (!z?.details) return null;
  try {
    const d = jsonLesen(z.details);
    const s = String(d?.sprache ?? d?.lang ?? '').slice(0, 2).toLowerCase();
    return SPRACHEN.includes(s) ? s : null;
  } catch {
    return null;
  }
}

/** Firmendaten für Absender und Bankverbindung: aktuelle Einstellungen, sonst die eingefrorenen der Rechnung. */
export function firmenDaten(firma, data) {
  const aktuell = istObjekt(firma.settings?.company) ? firma.settings.company : {};
  const eingefroren = istObjekt(data?.snapshot?.company) ? data.snapshot.company : {};
  const wert = (k) => {
    const a = typeof aktuell[k] === 'string' ? aktuell[k].trim() : '';
    if (a) return a;
    const b = typeof eingefroren[k] === 'string' ? eingefroren[k].trim() : '';
    return b || null;
  };
  const name = wert('name') ?? (typeof firma.name === 'string' ? firma.name.trim() : '') ?? '';
  const email = wert('email');
  return {
    name,
    email: emailOk(email) ? email : null,
    bankverbindung: { bank: wert('bank'), iban: wert('iban'), bic: wert('bic') },
  };
}

/** Anzeigename „<Firma> über Saldwell“, passend für den Mail-Kopf. */
export function absenderName(firmenname) {
  const n = [...String(firmenname ?? '').replace(/[\r\n<>"]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, 100).join('');
  return n ? `${n} über Saldwell` : 'Saldwell';
}

async function mailProtokoll(conn, { id, companyId, invoiceId, an, cc, betreff, status, fehler, messageId, automatisch, userId, jetzt }) {
  await conn.query(
    `INSERT INTO mail_sends (id, company_id, kind, invoice_id, recipient, cc, subject, status, error, message_id, automatic, created_by, created_at)
     VALUES (?, ?, 'erinnerung', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, companyId, invoiceId, kuerzen(an, 320), kuerzen(cc, 320), kuerzen(betreff, 250), status,
      kuerzen(fehler, 500), kuerzen(messageId, 250), automatisch ? 1 : 0, userId ?? null, jetzt]);
}

/**
 * Schickt eine Erinnerung für eine Rechnung (Zeile aus invoices mit data).
 * Prüft hier nur, was für jeden Weg gilt: offen, nicht storniert, Adresse, höchstens eine je Tag. Termin,
 * Pause und Tarif prüfen Job bzw. Route.
 * @returns {Promise<{ ergebnis: 'gesendet'|'fehler'|'uebersprungen', grund?: string, id?: string, an?: string }>}
 */
export async function erinnerungSenden(pool, mailer, { firma, z, einstellungen, jetzt = new Date(), automatisch, userId = null, log }) {
  const companyId = firma.id;
  const werte = rechnungsWerte(z, z.data, firma.settings);
  if (z.status !== 'erstellt' || !hatZahlstatus(werte.kind, werte.betragCent)) return { ergebnis: 'uebersprungen', grund: 'kein_zahlstatus' };
  const offenCents = werte.betragCent - Number(z.paid_cents ?? 0);
  if (offenCents <= 0 || z.payment_status === 'bezahlt') return { ergebnis: 'uebersprungen', grund: 'bezahlt' };
  if (await istStorniert(pool, companyId, z)) return { ergebnis: 'uebersprungen', grund: 'storniert' };
  const an = await empfaengerErmitteln(pool, companyId, z.id, z.data);
  if (!an) return { ergebnis: 'uebersprungen', grund: 'keine_adresse' };
  if (!z.due_date && werte.dueDate) await faelligkeitSetzen(pool, companyId, z.id, werte.dueDate);

  // Anspruch: bedingtes UPDATE, gewinnt nur ein Lauf je Rechnung und Tag
  const heute = berlinerTag(jetzt);
  const tagesanfang = berlinerTagesanfang(heute);
  const vorher = { anzahl: Number(z.reminder_count ?? 0), letzte: z.last_reminder_at ?? null };
  const [r] = await pool.query(
    `UPDATE invoices SET reminder_count = reminder_count + 1, last_reminder_at = ?, updated_at = updated_at
      WHERE id = ? AND company_id = ? AND status = 'erstellt' AND deleted_at IS NULL AND kind <> 'storno'
        AND payment_status <> 'bezahlt' AND reminder_count = ? AND reminder_count < 255
        AND (last_reminder_at IS NULL OR last_reminder_at < ?)
        ${automatisch ? 'AND reminders_paused = 0 AND dunning_level = 0' : ''}
        AND NOT EXISTS (SELECT 1 FROM mail_sends m WHERE m.company_id = ? AND m.invoice_id = ? AND m.kind = 'erinnerung'
                          AND m.created_at >= ?${automatisch ? '' : " AND m.status = 'gesendet'"})`,
    [jetzt, z.id, companyId, vorher.anzahl, tagesanfang, companyId, z.id, tagesanfang]);
  if (r.affectedRows !== 1) return { ergebnis: 'uebersprungen', grund: 'heute_schon' };

  const firmaDaten = firmenDaten(firma, z.data);
  const sprache = einstellungen.sprache ?? (await versandSprache(pool, companyId, z.id)) ?? 'de';
  const id = ulid(jetzt.getTime());
  const cc = einstellungen.kopieAnMich && firmaDaten.email && firmaDaten.email.toLowerCase() !== an.toLowerCase() ? firmaDaten.email : null;
  const nummer = z.final_number ?? z.number ?? '';
  let betreff = '';
  try {
    let pdf = null;
    try {
      pdf = await dateiLesen(pool, { companyId, clientId: z.client_id, art: 'pdf' });
    } catch (err) {
      log?.warn?.(`Erinnerung: PDF-Original nicht lesbar (${err?.message})`);
    }
    const mail = erinnerungsMail({
      sprache, firma: firmaDaten.name, nummer, datum: z.data?.date ?? z.issue_date, faellig: werte.dueDate,
      offenCents, waehrung: z.currency, bankverbindung: firmaDaten.bankverbindung, mitAnhang: Boolean(pdf),
    });
    betreff = mail.subject;
    const antwort = await mailer.send({
      to: an, subject: mail.subject, text: mail.text, html: mail.html,
      cc: cc ?? undefined, replyTo: firmaDaten.email ?? undefined, fromName: absenderName(firmaDaten.name),
      attachments: pdf ? [{ filename: pdf.dateiname, content: pdf.bytes, contentType: 'application/pdf' }] : undefined,
    });
    await inTransaktion(pool, async (conn) => {
      await mailProtokoll(conn, {
        id, companyId, invoiceId: z.id, an, cc, betreff, status: 'gesendet', messageId: antwort?.messageId ?? null, automatisch, userId, jetzt,
      });
      await anhaengen(conn, {
        companyId, userId, action: 'erinnerung.versendet', invoiceId: z.id, jetzt,
        details: { clientId: z.client_id, nummer, an, cc, anzahl: vorher.anzahl + 1, automatisch: Boolean(automatisch), mailId: id, offenCents, sprache },
      });
    });
    return { ergebnis: 'gesendet', id, an };
  } catch (err) {
    const text = err?.message ?? String(err);
    log?.warn?.(`Erinnerung für Rechnung ${nummer} fehlgeschlagen: ${text}`);
    // Fehler festhalten (sperrt weitere automatische Versuche für heute), Anspruch zurücknehmen
    await mailProtokoll(pool, {
      id, companyId, invoiceId: z.id, an, cc, betreff: betreff || `Zahlungserinnerung ${nummer}`, status: 'fehler', fehler: text, automatisch, userId, jetzt,
    }).catch((e) => log?.error?.(`Erinnerung: Fehler nicht protokolliert: ${e?.message}`));
    await pool.query(
      `UPDATE invoices SET reminder_count = ?, last_reminder_at = ?, updated_at = updated_at
        WHERE id = ? AND company_id = ? AND reminder_count = ?`,
      [vorher.anzahl, vorher.letzte, z.id, companyId, vorher.anzahl + 1]).catch((e) => log?.error?.(`Erinnerung: Zähler nicht zurückgesetzt: ${e?.message}`));
    return { ergebnis: 'fehler', grund: text, id, an };
  }
}

/**
 * Manuell eine Erinnerung schicken (Route). Wirft Anfragefehler mit klarer Meldung.
 * @returns {Promise<{ id: string, an: string }>}
 */
export async function erinnerungJetzt(pool, mailer, { companyId, userId, clientId, jetzt = new Date(), log }) {
  const firma = await firmaLesen(pool, companyId);
  if (!firma) throw anfragefehler(404, 'not_found', 'Diese Rechnung gibt es nicht.');
  const [[z]] = await pool.query(
    'SELECT * FROM invoices WHERE company_id = ? AND client_id = ? AND deleted_at IS NULL', [companyId, clientId]);
  if (!z) throw anfragefehler(404, 'not_found', 'Diese Rechnung gibt es nicht.');
  z.data = jsonLesen(z.data);
  if (z.status !== 'erstellt') throw anfragefehler(409, 'not_finalized', 'Die Rechnung ist noch ein Entwurf.');
  if (Number(z.reminder_count) >= MAX_MANUELL) {
    throw anfragefehler(409, 'too_many_reminders', `Für diese Rechnung gingen schon ${MAX_MANUELL} Erinnerungen raus. Ruf deinen Kunden am besten an.`);
  }
  const einstellungen = erinnerungenLesen(firma.plusSettings);
  const e = await erinnerungSenden(pool, mailer, { firma, z, einstellungen, jetzt, automatisch: false, userId, log });
  if (e.ergebnis === 'gesendet') return { id: e.id, an: e.an };
  if (e.ergebnis === 'fehler') {
    throw anfragefehler(502, 'mail_failed', 'Die E-Mail konnte nicht gesendet werden. Versuch es später noch einmal.');
  }
  const meldungen = {
    kein_zahlstatus: [409, 'no_payment_status', 'Für Stornorechnungen und Rechnungen ohne offenen Betrag gibt es keine Erinnerung.'],
    bezahlt: [409, 'already_paid', 'Diese Rechnung ist schon vollständig bezahlt.'],
    storniert: [409, 'invoice_cancelled', 'Diese Rechnung ist storniert. Dafür gehen keine Erinnerungen raus.'],
    keine_adresse: [422, 'no_recipient', 'Für diese Rechnung kennen wir keine E-Mail-Adresse des Kunden. Trag sie beim Kunden ein.'],
    heute_schon: [409, 'already_reminded_today', 'Heute ging schon eine Erinnerung für diese Rechnung raus.'],
  };
  const [status, code, text] = meldungen[e.grund] ?? [409, 'not_possible', 'Die Erinnerung ist gerade nicht möglich.'];
  throw anfragefehler(status, code, text);
}

/**
 * Job: automatische Erinnerungen für alle Firmen mit aktiven Erinnerungen und passendem Tarif.
 * Idempotent: höchstens eine Erinnerung je Rechnung und Berliner Tag, auch bei parallelen Läufen.
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ jetzt?: Date, log?: object, mailer: { send: Function }, limit?: number }} o
 * @returns {Promise<{ gesendet: number, fehler: number, uebersprungen: number }>}
 */
export async function erinnerungenLauf(pool, { jetzt = new Date(), log = console, mailer, limit = MAX_JE_LAUF, nurFirmen = null } = {}) {
  if (!mailer || typeof mailer.send !== 'function') throw new Error('erinnerungenLauf braucht opts.mailer');
  const ergebnis = { gesendet: 0, fehler: 0, uebersprungen: 0 };
  const heute = berlinerTag(jetzt);
  const [firmen] = await pool.query(
    `SELECT id FROM companies WHERE plus_settings IS NOT NULL
        AND JSON_UNQUOTE(JSON_EXTRACT(plus_settings, '$.erinnerungen.aktiv')) = 'true'
        ${Array.isArray(nurFirmen) ? 'AND id IN (?)' : ''}
      ORDER BY id`, Array.isArray(nurFirmen) ? [nurFirmen.length ? nurFirmen : ['']] : []);
  for (const { id: companyId } of firmen) {
    if (ergebnis.gesendet + ergebnis.fehler >= limit) break;
    try {
      const firma = await firmaLesen(pool, companyId);
      const einstellungen = erinnerungenLesen(firma?.plusSettings);
      if (!firma || !einstellungen.aktiv || !erlaubt(firma.plan, 'erinnerungen')) continue;
      const spaetesteFaelligkeit = addDays(heute, -einstellungen.tageNachFaelligkeit);
      const abstandGrenze = berlinerTagesanfang(addDays(heute, 1 - einstellungen.abstandTage));
      // Nur Rechnungen, die über Saldwell verschickt wurden (sent_at): Alte oder importierte
      // Rechnungen, deren Zahlung nie erfasst wurde, bekommen so keine ungewollte Erinnerung.
      // Nach der ersten Mahnung (dunning_level > 0, Phase G) laufen keine Erinnerungen mehr.
      const [zeilen] = await pool.query(
        `SELECT * FROM invoices
          WHERE company_id = ? AND status = 'erstellt' AND deleted_at IS NULL AND kind <> 'storno'
            AND payment_status <> 'bezahlt' AND reminders_paused = 0 AND sent_at IS NOT NULL
            AND dunning_level = 0 AND reminder_count < ? AND (due_date IS NULL OR due_date <= ?)
            AND (last_reminder_at IS NULL OR last_reminder_at < ?)
          ORDER BY due_date, id LIMIT ?`,
        [companyId, einstellungen.maxAnzahl, spaetesteFaelligkeit, abstandGrenze, limit]);
      // Stornierte Rechnungen bekommen nie eine Erinnerung
      const stornierte = zeilen.length ? await stornierteNummern(pool, companyId) : new Set();
      for (const z of zeilen) {
        if (ergebnis.gesendet + ergebnis.fehler >= limit) break;
        if (inStornierten(stornierte, z)) { ergebnis.uebersprungen++; continue; }
        try {
          z.data = jsonLesen(z.data);
          const werte = rechnungsWerte(z, z.data, firma.settings);
          if (!z.due_date && werte.dueDate) await faelligkeitSetzen(pool, companyId, z.id, werte.dueDate);
          const faellig = erinnerungFaellig({
            dueDate: werte.dueDate, anzahl: Number(z.reminder_count), einstellungen, heute,
            letzteTag: z.last_reminder_at ? berlinerTag(z.last_reminder_at) : null,
          });
          if (!faellig) { ergebnis.uebersprungen++; continue; }
          const e = await erinnerungSenden(pool, mailer, { firma, z, einstellungen, jetzt, automatisch: true, log });
          ergebnis[e.ergebnis]++;
        } catch (err) {
          ergebnis.fehler++;
          log?.error?.(`Erinnerungen: Rechnung ${z.id} fehlgeschlagen: ${err?.message}`);
        }
      }
    } catch (err) {
      ergebnis.fehler++;
      log?.error?.(`Erinnerungen: Firma ${companyId} fehlgeschlagen: ${err?.message}`);
    }
  }
  return ergebnis;
}

/** Job für erstelleZeitplan (server/plus/zeitplan.js), mit gebundenem Mailer. */
export function erinnerungenJob(mailer) {
  return { name: 'erinnerungen', lauf: (pool, ctx = {}) => erinnerungenLauf(pool, { ...ctx, mailer }) };
}
