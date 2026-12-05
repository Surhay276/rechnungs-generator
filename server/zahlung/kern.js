// Zahlstatus (TP18): Liste, Zahlungen erfassen und löschen, Pause der Erinnerungen.
// Jede Abfrage ist auf company_id beschränkt. Festgeschriebene Spalten der Rechnung
// (server/archiv/schutz.js) werden nie geändert, nur die Spalten aus 005_plus.sql.
// updated_at bleibt bei allen Änderungen stehen: Der Zahlstatus ist kein neuer Stand
// der Rechnung, die Cloud-Brücke soll deswegen nichts neu abgleichen.
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { inTransaktion, jsonLesen, iso } from '../daten/repo.js';
import { anhaengen } from '../archiv/kette.js';
import { erlaubt } from '../plus/tarif.js';
import { isValidIsoDate } from '../../shared/dates.js';
import { betragText } from './vorlagen.js';
import { inStornierten, istStorniert, rechnungsNummer, stornierteNummern } from './storno.js';
import {
  berlinerTag, erinnerungAbTag, erinnerungenLesen, faelligkeit, hatZahlstatus, istStorno,
  zahlstatusBerechnen, zahlungsStatus, zuZahlenCent,
} from './faelligkeit.js';

export const MAX_NOTIZ = 200;
const FRUEHESTES_DATUM = '2000-01-01';

const nichtGefunden = () => anfragefehler(404, 'not_found', 'Diese Rechnung gibt es nicht.');
const ungueltig = (meldung, extra) => anfragefehler(400, 'invalid_data', meldung, extra);
/** Fehler für Zahlungen, Erinnerungen und Mahnungen zu einer stornierten Rechnung. */
export const stornoFehler = (was) => anfragefehler(409, 'invoice_cancelled', `Diese Rechnung ist storniert. ${was}`);

const SPALTEN = `id, client_id, number, final_number, kind, status, issue_date, due_date, customer_name, currency,
  total_gross_cents, paid_cents, payment_status, paid_at, sent_at, reminder_count, last_reminder_at, reminders_paused, dunning_level, dunning_paused`;

const zahl = (v) => (v === null || v === undefined ? null : Number(v));
const dateText = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ?? null);

/** Firma mit Einstellungen der App und der Plus-Funktionen. */
export async function firmaLesen(conn, companyId, { sperren = false } = {}) {
  const [[z]] = await conn.query(
    `SELECT id, name, plan, settings, plus_settings FROM companies WHERE id = ?${sperren ? ' FOR UPDATE' : ''}`, [companyId]);
  if (!z) return null;
  return { ...z, settings: jsonLesen(z.settings) ?? {}, plusSettings: jsonLesen(z.plus_settings) ?? {} };
}

/** Abgeschlossene, nicht gelöschte Rechnung mit data. */
export async function rechnungLesen(conn, companyId, clientId, { sperren = false } = {}) {
  const [[z]] = await conn.query(
    `SELECT ${SPALTEN}, data FROM invoices WHERE company_id = ? AND client_id = ? AND deleted_at IS NULL${sperren ? ' FOR UPDATE' : ''}`,
    [companyId, clientId]);
  if (!z) return null;
  return { ...z, data: jsonLesen(z.data) };
}

/** Fälligkeit nachtragen, wenn noch leer (due_date ist nicht festgeschrieben). */
export async function faelligkeitSetzen(conn, companyId, invoiceId, due) {
  if (!isValidIsoDate(due)) return;
  await conn.query(
    'UPDATE invoices SET due_date = ?, updated_at = updated_at WHERE id = ? AND company_id = ? AND due_date IS NULL',
    [due, invoiceId, companyId]);
}

/** Betrag und Fälligkeit einer Zeile (data nur nötig, wenn due_date fehlt oder Abschläge abgehen). */
export function rechnungsWerte(z, data, firmenEinstellungen) {
  const kind = z.kind ?? data?.kind ?? 'invoice';
  const betragCent = data ? zuZahlenCent(data, firmenEinstellungen, z.total_gross_cents) : zahl(z.total_gross_cents);
  const due = istStorno(kind) ? null : dateText(z.due_date) ?? (data ? faelligkeit(data) : null);
  return { kind, betragCent, dueDate: due };
}

/** Braucht die Zeile data? (Fälligkeit fehlt oder Schlussrechnung mit Abschlägen) */
const brauchtDaten = (z) => (z.kind !== 'storno' && !z.due_date) || z.kind === 'final';

/** Eintrag für die Oberfläche (GET /api/zahlstatus). ctx.stornierte: Nummern aus stornierteNummern(). */
export function eintrag(z, werte, { heute, einstellungen, tarifErinnerungen, stornierte }) {
  const bezahltCent = zahl(z.paid_cents) ?? 0;
  const s = zahlstatusBerechnen({
    kind: werte.kind, betragCent: werte.betragCent, bezahltCent, dueDate: werte.dueDate, heute, storniert: inStornierten(stornierte, z),
  });
  const anzahl = Number(z.reminder_count ?? 0);
  const pausiert = Boolean(Number(z.reminders_paused));
  const mahnstufe = Number(z.dunning_level ?? 0);
  let naechste = null;
  // Nach der ersten Mahnung (Phase G) gehen keine automatischen Erinnerungen mehr raus
  if (['offen', 'teilweise', 'ueberfaellig'].includes(s.zahlstatus) && !pausiert && einstellungen.aktiv && tarifErinnerungen && z.sent_at && mahnstufe === 0) {
    const ab = erinnerungAbTag({
      dueDate: werte.dueDate, anzahl, letzteTag: z.last_reminder_at ? berlinerTag(z.last_reminder_at) : null, einstellungen,
    });
    naechste = ab === null ? null : ab < heute ? heute : ab;
  }
  return {
    clientId: z.client_id,
    number: z.final_number ?? z.number,
    customerName: z.customer_name,
    kind: werte.kind,
    issueDate: dateText(z.issue_date),
    dueDate: werte.dueDate,
    totalGrossCents: zahl(z.total_gross_cents),
    zuZahlenCents: hatZahlstatus(werte.kind, werte.betragCent) ? werte.betragCent : 0,
    paidCents: bezahltCent,
    offenCents: s.offenCents,
    currency: z.currency,
    zahlstatus: s.zahlstatus,
    tageUeberfaellig: s.tageUeberfaellig,
    paidAt: dateText(z.paid_at),
    erinnerungen: { anzahl, letzte: iso(z.last_reminder_at), pausiert, naechste },
    mahnstufe,
    mahnungPausiert: Boolean(Number(z.dunning_paused ?? 0)),
    sentAt: iso(z.sent_at),
  };
}

/** Kontext für eintrag(): heute (Berlin), Einstellungen, Tarif, Nummern der stornierten Rechnungen. */
export function kontext(firma, jetzt, stornierte = new Set()) {
  return {
    heute: berlinerTag(jetzt),
    einstellungen: erinnerungenLesen(firma.plusSettings),
    tarifErinnerungen: erlaubt(firma.plan, 'erinnerungen'),
    stornierte,
  };
}

/**
 * Alle abgeschlossenen Rechnungen der Firma mit Zahlstatus. Trägt fehlende Fälligkeiten nach.
 * @returns {Promise<{ rechnungen: object[], summen: { offen: Record<string, number>, ueberfaellig: Record<string, number> } }>}
 */
export async function zahlstatusListe(pool, companyId, { jetzt = new Date() } = {}) {
  const firma = await firmaLesen(pool, companyId);
  if (!firma) throw nichtGefunden();
  const ctx = kontext(firma, jetzt, await stornierteNummern(pool, companyId));
  const [zeilen] = await pool.query(
    `SELECT ${SPALTEN} FROM invoices WHERE company_id = ? AND status = 'erstellt' AND deleted_at IS NULL
      ORDER BY issue_date DESC, finalized_at DESC, id DESC`, [companyId]);
  // data nur für die Zeilen laden, die sie brauchen (in Blöcken)
  const daten = new Map();
  const ids = zeilen.filter(brauchtDaten).map((z) => z.id);
  for (let i = 0; i < ids.length; i += 500) {
    const [d] = await pool.query('SELECT id, data FROM invoices WHERE company_id = ? AND id IN (?)', [companyId, ids.slice(i, i + 500)]);
    for (const z of d) daten.set(z.id, jsonLesen(z.data));
  }
  const summen = { offen: {}, ueberfaellig: {} };
  const rechnungen = [];
  for (const z of zeilen) {
    const werte = rechnungsWerte(z, daten.get(z.id) ?? null, firma.settings);
    if (!z.due_date && werte.dueDate) await faelligkeitSetzen(pool, companyId, z.id, werte.dueDate);
    const e = eintrag(z, werte, ctx);
    if (e.offenCents > 0) {
      summen.offen[e.currency] = (summen.offen[e.currency] ?? 0) + e.offenCents;
      if (e.zahlstatus === 'ueberfaellig') summen.ueberfaellig[e.currency] = (summen.ueberfaellig[e.currency] ?? 0) + e.offenCents;
    }
    rechnungen.push(e);
  }
  return { rechnungen, summen };
}

/** Ein Eintrag (nach einer Änderung). */
export async function zahlstatusEintrag(conn, companyId, clientId, { jetzt = new Date() } = {}) {
  const firma = await firmaLesen(conn, companyId);
  const z = await rechnungLesen(conn, companyId, clientId);
  if (!firma || !z || z.status !== 'erstellt') throw nichtGefunden();
  const stornierte = new Set((await istStorniert(conn, companyId, z)) ? [String(rechnungsNummer(z))] : []);
  return eintrag(z, rechnungsWerte(z, z.data, firma.settings), kontext(firma, jetzt, stornierte));
}

// ---------- Zahlungen ----------

/** Firma und Rechnung sperren (gleiche Reihenfolge wie beim Abschluss: Firma, dann Rechnung). */
async function sperrenUndPruefen(conn, companyId, clientId) {
  const firma = await firmaLesen(conn, companyId, { sperren: true });
  if (!firma) throw nichtGefunden();
  const z = await rechnungLesen(conn, companyId, clientId, { sperren: true });
  if (!z) throw nichtGefunden();
  if (z.status !== 'erstellt') {
    throw anfragefehler(409, 'not_finalized', 'Die Rechnung ist noch ein Entwurf. Zahlungen erfasst du für abgeschlossene Rechnungen.');
  }
  const werte = rechnungsWerte(z, z.data, firma.settings);
  if (!hatZahlstatus(werte.kind, werte.betragCent)) {
    throw anfragefehler(409, 'no_payment_status', 'Für Stornorechnungen und Rechnungen ohne offenen Betrag gibt es keinen Zahlstatus.');
  }
  return { firma, z, werte };
}

/** paid_cents, payment_status und paid_at aus den nicht gelöschten Zahlungen nachführen. */
async function nachfuehren(conn, companyId, z, werte) {
  const [[s]] = await conn.query(
    `SELECT COALESCE(SUM(amount_cents), 0) AS summe, MAX(paid_on) AS letzte FROM invoice_payments
      WHERE company_id = ? AND invoice_id = ? AND deleted_at IS NULL`, [companyId, z.id]);
  const bezahlt = Number(s.summe);
  const status = zahlungsStatus(werte.betragCent, bezahlt);
  await conn.query(
    `UPDATE invoices SET paid_cents = ?, payment_status = ?, paid_at = ?, due_date = COALESCE(due_date, ?), updated_at = updated_at
      WHERE id = ? AND company_id = ?`,
    [bezahlt, status, status === 'bezahlt' ? dateText(s.letzte) : null, werte.dueDate, z.id, companyId]);
  return { bezahltCent: bezahlt, status };
}

function datumPruefen(datum, heute) {
  if (typeof datum !== 'string' || !isValidIsoDate(datum)) throw ungueltig('Das Datum fehlt oder ist ungültig (JJJJ-MM-TT).');
  if (datum > heute) throw ungueltig('Das Zahlungsdatum darf nicht in der Zukunft liegen.');
  if (datum < FRUEHESTES_DATUM) throw ungueltig('Das Zahlungsdatum ist zu weit in der Vergangenheit.');
  return datum;
}

function notizPruefen(notiz) {
  if (notiz === undefined || notiz === null) return null;
  if (typeof notiz !== 'string') throw ungueltig('Die Notiz muss Text sein.');
  const n = notiz.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if ([...n].length > MAX_NOTIZ) throw ungueltig(`Die Notiz darf höchstens ${MAX_NOTIZ} Zeichen lang sein.`);
  return n || null;
}

const zahlungAus = (z) => ({
  id: z.id,
  betragCent: Number(z.amount_cents),
  datum: dateText(z.paid_on),
  notiz: z.note ?? null,
  createdAt: iso(z.created_at),
  deletedAt: iso(z.deleted_at),
});

/**
 * Zahlung erfassen. Mit rest = true wird der ganze offene Rest gebucht („Als bezahlt markieren“).
 * @returns {Promise<{ zahlung: object, bezahltCent: number, status: string }>}
 */
export async function zahlungErfassen(pool, { companyId, userId = null, clientId, betragCent, datum, notiz, rest = false, jetzt = new Date() }) {
  const heute = berlinerTag(jetzt);
  const tag = datumPruefen(datum, heute);
  const text = notizPruefen(notiz);
  if (!rest && (!Number.isSafeInteger(betragCent) || betragCent <= 0)) {
    throw ungueltig('Der Betrag muss eine ganze Zahl in Cent und größer als 0 sein.');
  }
  return inTransaktion(pool, async (conn) => {
    const { z, werte } = await sperrenUndPruefen(conn, companyId, clientId);
    if (await istStorniert(conn, companyId, z)) throw stornoFehler('Zahlungen erfasst du dafür nicht mehr.');
    const [[s]] = await conn.query(
      'SELECT COALESCE(SUM(amount_cents), 0) AS summe FROM invoice_payments WHERE company_id = ? AND invoice_id = ? AND deleted_at IS NULL',
      [companyId, z.id]);
    const offen = werte.betragCent - Number(s.summe);
    if (offen <= 0) throw anfragefehler(409, 'already_paid', 'Diese Rechnung ist schon vollständig bezahlt.');
    const betrag = rest ? offen : betragCent;
    if (betrag > offen) {
      throw anfragefehler(400, 'amount_too_high',
        `Der Betrag ist höher als der offene Rest. Offen sind noch ${betragText(offen, z.currency, 'de')}.`,
        { offenCents: offen });
    }
    const id = ulid(jetzt.getTime());
    await conn.query(
      `INSERT INTO invoice_payments (id, company_id, invoice_id, amount_cents, paid_on, note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, companyId, z.id, betrag, tag, text, userId, jetzt]);
    const neu = await nachfuehren(conn, companyId, z, werte);
    await anhaengen(conn, {
      companyId, userId, action: 'zahlung.erfasst', invoiceId: z.id, jetzt,
      details: { clientId, nummer: z.final_number ?? z.number, zahlungId: id, betragCent: betrag, datum: tag, bezahltCent: neu.bezahltCent, status: neu.status },
    });
    return { zahlung: { id, betragCent: betrag, datum: tag, notiz: text, createdAt: iso(jetzt), deletedAt: null }, ...neu };
  });
}

/** Zahlung löschen (deleted_at setzen) und den Zahlstatus nachführen. */
export async function zahlungLoeschen(pool, { companyId, userId = null, clientId, zahlungId, jetzt = new Date() }) {
  return inTransaktion(pool, async (conn) => {
    const { z, werte } = await sperrenUndPruefen(conn, companyId, clientId);
    const [[p]] = await conn.query(
      `SELECT id, amount_cents, paid_on FROM invoice_payments
        WHERE id = ? AND company_id = ? AND invoice_id = ? AND deleted_at IS NULL FOR UPDATE`,
      [zahlungId, companyId, z.id]);
    if (!p) throw anfragefehler(404, 'not_found', 'Diese Zahlung gibt es nicht.');
    await conn.query('UPDATE invoice_payments SET deleted_at = ? WHERE id = ? AND company_id = ?', [jetzt, p.id, companyId]);
    const neu = await nachfuehren(conn, companyId, z, werte);
    await anhaengen(conn, {
      companyId, userId, action: 'zahlung.geloescht', invoiceId: z.id, jetzt,
      details: { clientId, nummer: z.final_number ?? z.number, zahlungId: p.id, betragCent: Number(p.amount_cents), datum: dateText(p.paid_on), bezahltCent: neu.bezahltCent, status: neu.status },
    });
    return neu;
  });
}

/** Alle Zahlungen einer Rechnung, auch gelöschte (mit deletedAt), älteste zuerst. */
export async function zahlungenListe(pool, companyId, clientId) {
  const z = await rechnungLesen(pool, companyId, clientId);
  if (!z || z.status !== 'erstellt') throw nichtGefunden();
  const [zeilen] = await pool.query(
    `SELECT id, amount_cents, paid_on, note, created_at, deleted_at FROM invoice_payments
      WHERE company_id = ? AND invoice_id = ? ORDER BY paid_on, created_at, id`, [companyId, z.id]);
  return zeilen.map(zahlungAus);
}

/** Automatische Erinnerungen für eine Rechnung pausieren oder fortsetzen. */
export async function erinnerungenPausieren(pool, { companyId, clientId, pausiert }) {
  const [r] = await pool.query(
    `UPDATE invoices SET reminders_paused = ?, updated_at = updated_at
      WHERE company_id = ? AND client_id = ? AND status = 'erstellt' AND deleted_at IS NULL`,
    [pausiert ? 1 : 0, companyId, clientId]);
  if (r.affectedRows !== 1) throw nichtGefunden();
}

/** Erinnerungs-Einstellungen speichern (andere Teile von plus_settings bleiben). */
export async function einstellungenSpeichern(pool, companyId, erinnerungen) {
  return inTransaktion(pool, async (conn) => {
    const firma = await firmaLesen(conn, companyId, { sperren: true });
    if (!firma) throw anfragefehler(404, 'not_found', 'Die Firma wurde nicht gefunden.');
    const plus = { ...(firma.plusSettings && typeof firma.plusSettings === 'object' ? firma.plusSettings : {}), erinnerungen };
    await conn.query('UPDATE companies SET plus_settings = ? WHERE id = ?', [JSON.stringify(plus), companyId]);
    return erinnerungen;
  });
}
