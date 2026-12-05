// Dashboard: reine Funktionen ohne Datenbank (Monat, Kennzahlen, letzte Rechnungen, Schritte, Backup).
// Zahlstatus, Fälligkeit und Zahlbetrag kommen aus server/zahlung, damit das Dashboard genau dieselben
// Zahlen zeigt wie die Zahlstatus-Liste. Hier wird nie etwas geschrieben: Fehlt die Fälligkeit in der
// Spalte due_date, wird sie aus den Daten berechnet (wie in zahlung/kern.js), aber nicht nachgetragen.
// Geld nur in Cent (ganze Zahlen), je Währung getrennt summiert.
import { berlinerMonat } from '../daten/grenze.js';
import { berlinerTag, erinnerungenLesen, faelligkeit, hatZahlstatus } from '../zahlung/faelligkeit.js';
import { erlaubt } from '../plus/tarif.js';
import { eintrag, rechnungsWerte } from '../zahlung/kern.js';
import { iso } from '../daten/repo.js';

/** Höchstzahl der Einträge in „letzte“. */
export const LETZTE_MAX = 5;
/** Angebote mit diesem Status sind noch offen (nicht abgelehnt, nicht umgewandelt). */
export const ANGEBOTE_OFFEN = Object.freeze(['entwurf', 'gesendet', 'angenommen']);
/** Zahlstatus, bei denen noch Geld offen ist. */
const OFFEN = new Set(['offen', 'teilweise', 'ueberfaellig']);

const zahl = (v) => (v === null || v === undefined ? null : Number(v));
const dateText = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ?? null);

/**
 * Aktueller Berliner Monat und erster Tag des Folgemonats.
 * @returns {{ monat: string, naechsterReset: string, heute: string }}
 */
export function monatsDaten(jetzt = new Date()) {
  const { monat } = berlinerMonat(jetzt);
  const [j, m] = monat.split('-').map(Number);
  const nj = m === 12 ? j + 1 : j;
  const nm = m === 12 ? 1 : m + 1;
  return {
    monat,
    naechsterReset: `${String(nj).padStart(4, '0')}-${String(nm).padStart(2, '0')}-01`,
    heute: berlinerTag(jetzt),
  };
}

/** Liegt das ISO-Datum im Monat 'YYYY-MM'? */
export const imMonat = (datum, monat) => typeof datum === 'string' && datum.slice(0, 7) === monat;

const leer = () => ({ anzahl: 0, summen: {} });
function addieren(kennzahl, waehrung, cent) {
  kennzahl.anzahl += 1;
  kennzahl.summen[waehrung] = (kennzahl.summen[waehrung] ?? 0) + cent;
}

/**
 * Zahlstatus aller abgeschlossenen Rechnungen (ohne Schreiben).
 * @param {object[]} zeilen  abgeschlossene, nicht gelöschte Rechnungen (Spalten wie zahlung/kern.js)
 * @param {Map<string, object>} daten  data je Rechnungs-id (nur für Zeilen, die sie brauchen)
 * @param {object} firma  { settings, plusSettings, plan } wie zahlung/kern.js firmaLesen
 * @param {object} ctx  Kontext aus zahlung/kern.js kontext()
 * @returns {Map<string, { z: object, werte: object, e: object }>} je Rechnungs-id
 */
export function zahlstatusJeRechnung(zeilen, daten, firma, ctx) {
  const out = new Map();
  for (const z of zeilen) {
    const werte = rechnungsWerte(z, daten.get(z.id) ?? null, firma.settings);
    out.set(z.id, { z, werte, e: eintrag(z, werte, ctx) });
  }
  return out;
}

/**
 * Kennzahlen und Schritte aus dem Zahlstatus und den Zahlungen.
 * @param {Map<string, { z, werte, e }>} status  aus zahlstatusJeRechnung
 * @param {Map<string, { monatCents: number, anzahl: number }>} zahlungen  nicht gelöschte Zahlungen je
 *        Rechnungs-id: Summe im Monat und Anzahl insgesamt (auch außerhalb des Monats)
 * @param {string} monat  'YYYY-MM' (Berlin)
 */
export function kennzahlenBerechnen(status, zahlungen, monat) {
  const offen = leer();
  const ueberfaellig = leer();
  const bezahltMonat = leer();
  let ungesendet = 0;
  for (const [id, { z, werte, e }] of status) {
    if (e.offenCents > 0) {
      addieren(offen, e.currency, e.offenCents);
      if (e.zahlstatus === 'ueberfaellig') addieren(ueberfaellig, e.currency, e.offenCents);
    }
    if (OFFEN.has(e.zahlstatus) && !z.sent_at) ungesendet += 1;
    // Storno und Beträge ≤ 0 haben keinen Zahlstatus, also auch keine Zahlungen im Dashboard
    if (!hatZahlstatus(werte.kind, werte.betragCent)) continue;
    const p = zahlungen.get(id);
    if (p && p.anzahl > 0) {
      if (p.monatCents > 0) addieren(bezahltMonat, e.currency, p.monatCents);
    } else if (imMonat(dateText(z.paid_at), monat)) {
      // Als bezahlt markiert ohne Zahlungszeilen: Betrag zählt im Monat von paid_at
      const bezahlt = zahl(z.paid_cents) ?? 0;
      const cent = bezahlt > 0 ? bezahlt : (z.payment_status === 'bezahlt' ? werte.betragCent : 0);
      if (cent > 0) addieren(bezahltMonat, e.currency, cent);
    }
  }
  return {
    kennzahlen: { offen, ueberfaellig, bezahltMonat },
    schritte: { ungesendet, ueberfaellig: ueberfaellig.anzahl },
  };
}

/**
 * Hinweis „Automatische Zahlungserinnerungen einschalten“: nur, wenn der Tarif Erinnerungen hat, sie aus sind
 * und mindestens eine überfällige Rechnung über Saldwell versendet wurde (sent_at, server/versand). Nur dann
 * kennt Saldwell die Empfängeradresse für die Erinnerung. Der Standard bleibt aus (Produktentscheidung).
 * @param {Map<string, { z, e }>} status aus zahlstatusJeRechnung
 * @param {{ plan?: string, plusSettings?: object }} firma
 */
export function erinnerungVorschlagen(status, firma) {
  if (!erlaubt(firma?.plan ?? 'free', 'erinnerungen')) return false;
  if (erinnerungenLesen(firma?.plusSettings).aktiv) return false;
  for (const { z, e } of status.values()) {
    if (e.zahlstatus === 'ueberfaellig' && z.sent_at) return true;
  }
  return false;
}

/**
 * Eintrag für „letzte“. Abgeschlossene Rechnungen mit Zahlstatus aus status, Entwürfe ohne.
 * @param {object} z  Zeile (mit data bei Entwürfen)
 * @param {{ e: object }|undefined} s  Zahlstatus der Rechnung (nur abgeschlossene)
 */
export function letzterEintrag(z, s) {
  const entwurf = z.status !== 'erstellt';
  const data = z.data ?? null;
  return {
    clientId: z.client_id,
    number: z.final_number ?? z.number ?? null,
    customerName: z.customer_name ?? null,
    kind: z.kind ?? data?.kind ?? 'invoice',
    status: entwurf ? 'entwurf' : 'erstellt',
    issueDate: dateText(z.issue_date),
    dueDate: s ? s.e.dueDate : (dateText(z.due_date) ?? (data ? faelligkeit(data) : null)),
    totalGrossCents: zahl(z.total_gross_cents),
    currency: z.currency,
    zahlstatus: s ? s.e.zahlstatus : null,
    tageUeberfaellig: s ? s.e.tageUeberfaellig : null,
    sentAt: iso(z.sent_at),
    updatedAt: iso(z.updated_at),
  };
}
