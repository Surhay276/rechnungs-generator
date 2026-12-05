// Dashboard: Fastify-Plugin mit GET /api/dashboard (nur lesend, für alle Tarife).
// Nur angemeldet mit bestätigter E-Mail (requireKonto, wie /api/nutzung) und immer auf
// request.konto.company.id beschränkt. Schreibt nichts: Fehlende Fälligkeiten werden berechnet,
// aber nicht nachgetragen (anders als GET /api/zahlstatus). Wenige Abfragen, kein N+1.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { berlinerMonat, grenzeFuer } from '../daten/grenze.js';
import { entwuerfeAnzahl, erstelltImZeitraum, jsonLesen } from '../daten/repo.js';
import { firmaLesen, kontext } from '../zahlung/kern.js';
import { stornierteNummern } from '../zahlung/storno.js';
import { ladeAnsicht } from '../einrichtung/index.js';
import {
  ANGEBOTE_OFFEN, LETZTE_MAX, erinnerungVorschlagen, kennzahlenBerechnen, letzterEintrag, monatsDaten, zahlstatusJeRechnung,
} from './kern.js';

// Spalten wie in zahlung/kern.js (ohne data)
const SPALTEN = `id, client_id, number, final_number, kind, status, issue_date, due_date, customer_name, currency,
  total_gross_cents, paid_cents, payment_status, paid_at, sent_at, reminder_count, last_reminder_at, reminders_paused,
  dunning_level, dunning_paused, updated_at`;

/** Braucht die Zeile data? (wie zahlung/kern.js: Fälligkeit fehlt oder Schlussrechnung mit Abschlägen) */
const brauchtDaten = (z) => (z.kind !== 'storno' && !z.due_date) || z.kind === 'final';

/**
 * Alle Werte für das Dashboard der Firma.
 * @param {import('mysql2/promise').Pool} pool
 * @param {string} companyId
 * @param {{ jetzt?: Date }} [o]
 */
export async function dashboardLesen(pool, companyId, { jetzt = new Date() } = {}) {
  const firma = await firmaLesen(pool, companyId);
  if (!firma) throw anfragefehler(404, 'not_found', 'Die Firma wurde nicht gefunden.');
  const { monat, naechsterReset } = monatsDaten(jetzt);
  const monatsanfang = `${monat}-01`;
  const { von, bis } = berlinerMonat(jetzt);

  const [[zeilen], [zahlZeilen], [letzteZeilen], [[angebote]], erstellt, entwuerfe, stornierte, [[serien]]] = await Promise.all([
    pool.query(
      `SELECT ${SPALTEN} FROM invoices WHERE company_id = ? AND status = 'erstellt' AND deleted_at IS NULL`, [companyId]),
    // Nicht gelöschte Zahlungen je Rechnung: Summe im Berliner Monat und Anzahl insgesamt
    pool.query(
      `SELECT invoice_id, COUNT(*) AS anzahl,
              COALESCE(SUM(CASE WHEN paid_on >= ? AND paid_on < ? THEN amount_cents ELSE 0 END), 0) AS monat_cents
         FROM invoice_payments WHERE company_id = ? AND deleted_at IS NULL GROUP BY invoice_id`,
      [monatsanfang, naechsterReset, companyId]),
    pool.query(
      `SELECT ${SPALTEN}, data FROM invoices WHERE company_id = ? AND deleted_at IS NULL
        ORDER BY updated_at DESC, id DESC LIMIT ?`, [companyId, LETZTE_MAX]),
    pool.query(
      'SELECT COUNT(*) AS n FROM offers WHERE company_id = ? AND deleted_at IS NULL AND status IN (?)',
      [companyId, ANGEBOTE_OFFEN]),
    erstelltImZeitraum(pool, companyId, von, bis),
    entwuerfeAnzahl(pool, companyId),
    // Stornierte Rechnungen sind nie offen oder überfällig (zahlstatus 'storniert')
    stornierteNummern(pool, companyId),
    // Aktive Serien, deren letzter Lauf ein Problem hatte (last_error, server/serien/lauf.js)
    pool.query(
      'SELECT COUNT(*) AS n FROM recurring_invoices WHERE company_id = ? AND deleted_at IS NULL AND active = 1 AND last_error IS NOT NULL',
      [companyId]),
  ]);

  // data nur für die Zeilen laden, die sie brauchen (in Blöcken, wie zahlung/kern.js)
  // (data der letzten Rechnungen nur für Zeilen übernehmen, die sie brauchen, damit die Beträge
  // genau denen von GET /api/zahlstatus entsprechen)
  const letzteDaten = new Map(letzteZeilen.map((z) => [z.id, jsonLesen(z.data)]));
  const daten = new Map();
  for (const z of zeilen) if (brauchtDaten(z) && letzteDaten.has(z.id)) daten.set(z.id, letzteDaten.get(z.id));
  const ids = zeilen.filter((z) => brauchtDaten(z) && !daten.has(z.id)).map((z) => z.id);
  for (let i = 0; i < ids.length; i += 500) {
    const [d] = await pool.query('SELECT id, data FROM invoices WHERE company_id = ? AND id IN (?)', [companyId, ids.slice(i, i + 500)]);
    for (const z of d) daten.set(z.id, jsonLesen(z.data));
  }

  const status = zahlstatusJeRechnung(zeilen, daten, firma, kontext(firma, jetzt, stornierte));
  const zahlungen = new Map(zahlZeilen.map((p) => [p.invoice_id, { anzahl: Number(p.anzahl), monatCents: Number(p.monat_cents) }]));
  const { kennzahlen, schritte } = kennzahlenBerechnen(status, zahlungen, monat);
  const grenze = grenzeFuer(firma.plan);

  return {
    monat,
    naechsterReset,
    kennzahlen,
    letzte: letzteZeilen.map((z) => letzterEintrag({ ...z, data: letzteDaten.get(z.id) ?? null }, status.get(z.id))),
    schritte: {
      entwuerfe,
      ungesendet: schritte.ungesendet,
      ueberfaellig: schritte.ueberfaellig,
      angeboteOffen: Number(angebote.n),
      serienFehler: Number(serien.n),
      erinnerungenAus: erinnerungVorschlagen(status, firma),
    },
    backup: {
      plan: firma.plan,
      erstellt,
      grenze,
      verbleibend: Math.max(0, grenze - erstellt),
      gesichert: zeilen.length,
    },
  };
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, uhr?: () => Date }} opts
 */
export async function dashboardPlugin(app, { pool, uhr = () => new Date() }) {
  if (!pool) throw new Error('dashboardPlugin braucht opts.pool');
  // Mit der Ansicht der Übersicht (wie GET /api/konto/ansicht): eine Anfrage weniger beim Laden.
  // Scheitert nur die Ansicht, kommt das Dashboard trotzdem (ansicht: null, die Seite nutzt dann ihren Merker).
  app.get('/api/dashboard', { preHandler: requireKonto }, async (request) => {
    const [d, ansicht] = await Promise.all([
      dashboardLesen(pool, request.konto.company.id, { jetzt: uhr() }),
      ladeAnsicht(pool, request.konto).catch((err) => { request.log.warn({ err }, 'dashboard: Ansicht nicht geladen'); return null; }),
    ]);
    return { ...d, ansicht };
  });
}
