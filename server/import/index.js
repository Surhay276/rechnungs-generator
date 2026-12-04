// Umzug (TP14): Sicherung der Gratis-App und Kunden-CSV (sevdesk, Lexware, allgemein) importieren.
// Routen (alle mit requireKonto, Daten nur für request.konto.company.id):
//   POST /api/import/sicherung[?vorschau=1]  JSON-Sicherung, bodyLimit 25 MB
//   POST /api/import/kunden[?vorschau=1]     CSV roh (text/csv, text/plain), bodyLimit 5 MB
// Vorhandene Datensätze (gleiche client_id) werden nie überschrieben. source = 'import'.
// Das Plugin ist gekapselt (kein skip-override): der CSV-Parser gilt nur für diese Routen.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { leseCsv } from './csv.js';
import { csvZuKunden, hatNamensSpalte } from './kunden.js';
import { zerlegeSicherung, MAX_KUNDEN } from './sicherung.js';

const MB = 1024 * 1024;
export const LIMIT_SICHERUNG = 25 * MB;
export const LIMIT_CSV = 5 * MB;
const VORSCHAU_KUNDEN = 20;
const CSV_TYPEN = ['text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel', 'text/comma-separated-values', 'application/octet-stream'];

const istVorschau = (request) => ['1', 'true', 'ja'].includes(String(request.query?.vorschau ?? '').toLowerCase());

/** Teilt ein Array in Stücke (für IN-Listen und Mehrfach-INSERTs). */
function stuecke(liste, groesse) {
  const out = [];
  for (let i = 0; i < liste.length; i += groesse) out.push(liste.slice(i, i + groesse));
  return out;
}

/** Stücke nach Anzahl und ungefährer Größe (max_allowed_packet nicht überschreiten). */
function stueckeNachGroesse(zeilen, maxAnzahl, maxBytes) {
  const out = [];
  let akt = [];
  let bytes = 0;
  for (const z of zeilen) {
    if (akt.length && (akt.length >= maxAnzahl || bytes + z.groesse > maxBytes)) { out.push(akt); akt = []; bytes = 0; }
    akt.push(z);
    bytes += z.groesse;
  }
  if (akt.length) out.push(akt);
  return out;
}

/** Vorhandene client_ids einer Tabelle (auch gelöschte: der eindeutige Schlüssel gilt weiter). */
async function vorhandeneIds(db, tabelle, companyId, clientIds) {
  const vorhanden = new Set();
  for (const teil of stuecke(clientIds, 1000)) {
    if (!teil.length) continue;
    const [rows] = await db.query(`SELECT client_id FROM ${tabelle} WHERE company_id = ? AND client_id IN (?)`, [companyId, teil]);
    for (const r of rows) vorhanden.add(r.client_id);
  }
  return vorhanden;
}

async function kundenEinfuegen(conn, companyId, kunden) {
  const zeilen = kunden.map((k) => {
    const json = JSON.stringify(k.data);
    return { werte: [ulid(), companyId, k.clientId, k.name, k.email, json, 'import'], groesse: json.length + 200 };
  });
  for (const teil of stueckeNachGroesse(zeilen, 500, 2 * MB)) {
    await conn.query('INSERT INTO customers (id, company_id, client_id, name, email, data, source) VALUES ?', [teil.map((z) => z.werte)]);
  }
}

async function protokoll(conn, konto, action, details) {
  await conn.query(
    'INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)',
    [konto.company.id, konto.user.id, action, 'company', konto.company.id, JSON.stringify(details)],
  );
}

/** Führt fn in einer Transaktion aus, mit Sperre auf die Firma (keine parallelen Importe). */
async function inTransaktion(pool, companyId, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[firma]] = await conn.query('SELECT id, settings IS NULL AS ohne_einstellungen FROM companies WHERE id = ? FOR UPDATE', [companyId]);
    if (!firma) throw anfragefehler(404, 'no_company', 'Deine Firma wurde nicht gefunden.');
    const ergebnis = await fn(conn, firma);
    await conn.commit();
    return ergebnis;
  } catch (err) {
    try { await conn.rollback(); } catch { /* Verbindung schon weg */ }
    if (err?.code === 'ER_DUP_ENTRY') {
      throw anfragefehler(409, 'conflict', 'Während des Imports wurden gleichzeitig Daten geändert. Bitte starte den Import noch einmal.');
    }
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool }} opts
 */
export async function importPlugin(app, { pool }) {
  if (!pool) throw new Error('importPlugin braucht einen Datenbank-Pool.');

  // CSV roh als Buffer annehmen, nur in diesem Plugin (gekapselt).
  for (const typ of CSV_TYPEN) {
    if (app.hasContentTypeParser(typ)) app.removeContentTypeParser(typ);
  }
  app.addContentTypeParser(CSV_TYPEN, { parseAs: 'buffer', bodyLimit: LIMIT_CSV }, (request, body, done) => done(null, body));

  // Fastify-Fehler (zu groß, falscher Typ, kaputtes JSON) in verständliche Meldungen übersetzen,
  // dann an den Fehler-Handler der App weiterreichen (einheitliches Antwortformat).
  app.setErrorHandler((err, request) => {
    const csv = request.url.startsWith('/api/import/kunden');
    if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      throw anfragefehler(413, 'import_zu_gross', csv
        ? 'Die CSV-Datei ist größer als 5 MB. Teile sie bitte in mehrere Dateien auf.'
        : 'Die Sicherung ist größer als 25 MB. Schreib uns, dann helfen wir beim Umzug.');
    }
    if (err.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      throw anfragefehler(415, 'falscher_typ', csv
        ? 'Bitte schicke die Kunden als CSV-Datei.'
        : 'Bitte schicke die Sicherung als JSON-Datei.');
    }
    if (err.code === 'FST_ERR_CTP_INVALID_JSON_BODY' || err.code === 'FST_ERR_CTP_EMPTY_JSON_BODY'
      || (err.statusCode === 400 && err instanceof SyntaxError)) {
      throw anfragefehler(400, 'keine_sicherung', 'Die Datei ist keine gültige Sicherung (kein lesbares JSON).');
    }
    throw err;
  });

  // ---------- Sicherung der Gratis-App ----------
  app.post('/api/import/sicherung', { preHandler: requireKonto, bodyLimit: LIMIT_SICHERUNG }, async (request) => {
    const konto = request.konto;
    const companyId = konto.company.id;
    const teile = zerlegeSicherung(request.body);
    const vorschau = istVorschau(request);

    const zaehle = async (db, ohneEinstellungen) => {
      const vorhR = await vorhandeneIds(db, 'invoices', companyId, teile.rechnungen.map((r) => r.clientId));
      const vorhK = await vorhandeneIds(db, 'customers', companyId, teile.kunden.map((k) => k.clientId));
      const neueR = teile.rechnungen.filter((r) => !vorhR.has(r.clientId));
      const neueK = teile.kunden.filter((k) => !vorhK.has(k.clientId));
      const antwort = {
        rechnungen: {
          neu: neueR.length,
          vorhanden: teile.rechnungen.length - neueR.length,
          entwuerfe: neueR.filter((r) => r.status === 'entwurf').length,
          erstellt: neueR.filter((r) => r.status === 'erstellt').length,
        },
        kunden: { neu: neueK.length, vorhanden: teile.kunden.length - neueK.length },
        einstellungen: ohneEinstellungen ? 'uebernommen' : 'behalten',
        originaleUebersprungen: teile.originale,
        fehler: teile.fehler.slice(0, 50),
      };
      return { antwort, neueR, neueK };
    };

    if (vorschau) {
      const [[firma]] = await pool.query('SELECT settings IS NULL AS ohne_einstellungen FROM companies WHERE id = ?', [companyId]);
      if (!firma) throw anfragefehler(404, 'no_company', 'Deine Firma wurde nicht gefunden.');
      return { vorschau: true, ...(await zaehle(pool, Boolean(Number(firma.ohne_einstellungen)))).antwort };
    }

    return inTransaktion(pool, companyId, async (conn, firma) => {
      const ohneEinstellungen = Boolean(Number(firma.ohne_einstellungen));
      const { antwort, neueR, neueK } = await zaehle(conn, ohneEinstellungen);

      const zeilen = neueR.map((r) => {
        const json = JSON.stringify(r.data);
        return {
          werte: [ulid(), companyId, r.clientId, r.number, r.status, r.kind, r.issueDate, r.customerName, r.currency,
            r.totalGrossCents, json, 'import', r.finalizedAt, konto.user.id],
          groesse: json.length + 500,
        };
      });
      for (const teil of stueckeNachGroesse(zeilen, 200, 2 * MB)) {
        await conn.query(
          'INSERT INTO invoices (id, company_id, client_id, number, status, kind, issue_date, customer_name, currency, '
          + 'total_gross_cents, data, source, finalized_at, created_by) VALUES ?',
          [teil.map((z) => z.werte)],
        );
      }
      await kundenEinfuegen(conn, companyId, neueK);
      if (ohneEinstellungen) {
        await conn.query('UPDATE companies SET settings = ?, settings_version = 1 WHERE id = ? AND settings IS NULL',
          [JSON.stringify(teile.settings), companyId]);
      }
      await protokoll(conn, konto, 'import.sicherung', {
        rechnungen: antwort.rechnungen, kunden: antwort.kunden, einstellungen: antwort.einstellungen,
        originaleUebersprungen: antwort.originaleUebersprungen, fehler: teile.fehler.length,
      });
      return antwort;
    });
  });

  // ---------- Kunden-CSV ----------
  app.post('/api/import/kunden', { preHandler: requireKonto, bodyLimit: LIMIT_CSV }, async (request) => {
    const konto = request.konto;
    const companyId = konto.company.id;
    const roh = request.body;
    if (!roh || (typeof roh !== 'string' && !(roh instanceof Uint8Array)) || roh.length === 0) {
      throw anfragefehler(400, 'csv_leer', 'Die CSV-Datei ist leer.');
    }
    const csv = leseCsv(roh);
    if (!csv.kopf.length || !hatNamensSpalte(csv.kopf)) {
      throw anfragefehler(400, 'csv_spalten', 'In der ersten Zeile fehlt eine Spalte für den Namen (z. B. Firma, Firmenname, Organisation, Name oder Vorname und Nachname).');
    }
    if (csv.datensaetze.length > MAX_KUNDEN) {
      throw anfragefehler(413, 'import_zu_gross', `Die Datei enthält ${csv.datensaetze.length} Zeilen. Pro Import gehen höchstens ${MAX_KUNDEN} Kunden.`, { grenze: MAX_KUNDEN });
    }
    const { format, kunden, fehler } = csvZuKunden(csv);
    const zeilen = kunden.map((k) => ({ clientId: k.id, name: k.name, email: k.email || null, data: k }));

    const antwortVon = (vorhanden) => ({
      format,
      zeilen: csv.datensaetze.length,
      neu: zeilen.filter((z) => !vorhanden.has(z.clientId)).length,
      vorhanden: zeilen.filter((z) => vorhanden.has(z.clientId)).length,
      kunden: kunden.slice(0, VORSCHAU_KUNDEN),
      fehler: fehler.slice(0, 200),
    });

    if (istVorschau(request)) {
      const vorhanden = await vorhandeneIds(pool, 'customers', companyId, zeilen.map((z) => z.clientId));
      return { vorschau: true, ...antwortVon(vorhanden) };
    }

    return inTransaktion(pool, companyId, async (conn) => {
      const vorhanden = await vorhandeneIds(conn, 'customers', companyId, zeilen.map((z) => z.clientId));
      await kundenEinfuegen(conn, companyId, zeilen.filter((z) => !vorhanden.has(z.clientId)));
      const antwort = antwortVon(vorhanden);
      await protokoll(conn, konto, 'import.kunden', {
        format, zeilen: antwort.zeilen, neu: antwort.neu, vorhanden: antwort.vorhanden, fehler: fehler.length,
        kodierung: csv.kodierung,
      });
      return antwort;
    });
  });
}
