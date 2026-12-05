// Umzug (TP14): Sicherung der Gratis-App und Kunden-CSV (sevdesk, Lexware, allgemein) importieren.
// Routen (alle mit requireKonto, Daten nur für request.konto.company.id):
//   POST /api/import/sicherung[?vorschau=1][&teil=1]  JSON-Sicherung, bodyLimit 25 MB
//   POST /api/import/kunden[?vorschau=1][&teil=1]     CSV roh (text/csv, text/plain), bodyLimit 5 MB
// Vorhandene Datensätze (gleiche client_id) werden nie überschrieben. source = 'import'.
// Abgeschlossene Rechnungen, deren Nummer es in der Firma schon gibt (oder die in der Sicherung doppelt
// vorkommt), werden übersprungen und in der Vorschau gemeldet (rechnungen.doppelt, doppelteNummern):
// eine Rechnungsnummer darf nur einmal vergeben sein (§ 14 Abs. 4 Nr. 4 UStG).
// Schutz gegen Überflutung: Kunden und importierte Rechnungen haben je Tarif eine Grenze
// (grenze.js). Würde ein Import sie überschreiten, gibt es 402 und nichts wird gespeichert;
// die Vorschau meldet das (grenzeUeberschritten, grenze.*.frei). Mit teil=1 kommen stattdessen die ersten
// Einträge bis zur Grenze (Reihenfolge der Datei), der Rest wird ausgelassen (ausgelassen).
// Logos landen einmal je Firma in company_assets.
// Das Plugin ist gekapselt (kein skip-override): der CSV-Parser gilt nur für diese Routen.
import { requireKonto } from '../auth/guard.js';
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { leseCsv } from './csv.js';
import { csvZuKunden, hatNamensSpalte } from './kunden.js';
import { zerlegeSicherung, MAX_KUNDEN } from './sicherung.js';
import { grenzenFuer, naechsterTarif } from '../daten/grenze.js';
import { upgradeUrlFuer } from '../plus/tarif.js';
import { auslagern, PFADE_EINSTELLUNGEN, PFADE_RECHNUNG } from '../daten/assets.js';
import * as repo from '../daten/repo.js';

const MB = 1024 * 1024;
export const LIMIT_SICHERUNG = 25 * MB;
export const LIMIT_CSV = 5 * MB;
const VORSCHAU_KUNDEN = 20;
const CSV_TYPEN = ['text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel', 'text/comma-separated-values', 'application/octet-stream'];

const TARIF_NAME = { free: 'Free', plus: 'Plus', pro: 'Pro' };

/** 402 bei überschrittener Grenze, mit Hinweis auf den nächsten Tarif (wie in daten/index.js). */
function grenzeFehler(code, plan, text, { grenze, anzahl, neu }) {
  const naechster = naechsterTarif(plan);
  const zusatz = naechster
    ? ` Mit Saldwell ${TARIF_NAME[naechster]} geht mehr.`
    : ' Wenn du mehr brauchst, schreib uns an kontakt@saldwell.com.';
  return anfragefehler(402, code, text + zusatz, { plan, grenze, anzahl, neu, upgradeUrl: upgradeUrlFuer(naechster) });
}

/** Bestand und Grenzen der Firma für Kunden und importierte Rechnungen. */
async function grenzStand(db, companyId, plan) {
  const g = grenzenFuer(plan);
  return {
    plan: plan ?? 'free',
    kunden: { anzahl: await repo.kundenAnzahl(db, companyId), grenze: g.kunden },
    rechnungen: { anzahl: await repo.importierteRechnungen(db, companyId), grenze: g.importRechnungen },
  };
}

const ueber = (teil, neu) => teil.anzahl + neu > teil.grenze;

function kundenGrenzeFehler(stand, neu) {
  const { anzahl, grenze } = stand.kunden;
  return grenzeFehler('customer_limit', stand.plan,
    `Mit deinem Tarif ${TARIF_NAME[stand.plan] ?? 'Free'} kannst du höchstens ${grenze} Kunden speichern. `
    + `Du hast schon ${anzahl}, der Import bringt ${neu} neue. Es wurde nichts importiert.`,
    { grenze, anzahl, neu });
}

function rechnungsGrenzeFehler(stand, neu) {
  const { anzahl, grenze } = stand.rechnungen;
  return grenzeFehler('import_limit', stand.plan,
    `Mit deinem Tarif ${TARIF_NAME[stand.plan] ?? 'Free'} kannst du höchstens ${grenze} Rechnungen importieren. `
    + `Du hast schon ${anzahl} importiert, die Sicherung bringt ${neu} neue. Es wurde nichts importiert.`,
    { grenze, anzahl, neu });
}

/**
 * Lagert das Logo im Snapshot einer Rechnung aus. Gleiche Logos (meist in allen
 * Rechnungen dasselbe) werden je Import nur einmal gehasht und an die Datenbank geschickt.
 */
async function rechnungAuslagern(conn, companyId, data, cache) {
  const logo = data?.snapshot?.company?.logo;
  if (typeof logo === 'string' && cache.has(logo)) {
    const kopie = structuredClone(data);
    kopie.snapshot.company.logo = cache.get(logo);
    return kopie;
  }
  const neu = await auslagern(conn, companyId, data, PFADE_RECHNUNG);
  if (typeof logo === 'string' && neu !== data) cache.set(logo, neu.snapshot.company.logo);
  return neu;
}

const jaWert = (w) => ['1', 'true', 'ja'].includes(String(w ?? '').toLowerCase());
const istVorschau = (request) => jaWert(request.query?.vorschau);
const istTeil = (request) => jaWert(request.query?.teil);
/** Freie Plätze bis zur Grenze (nie negativ). */
export const frei = (teil) => Math.max(0, teil.grenze - teil.anzahl);

/**
 * Abgeschlossene Rechnungen mit schon vergebener Nummer aussortieren.
 * @param {object[]} rechnungen neue Rechnungen aus zerlegeSicherung (Reihenfolge der Datei)
 * @param {Set<string>} vergeben Nummern abgeschlossener Rechnungen der Firma
 * @returns {{ behalten: object[], doppelt: object[] }}
 */
export function ohneDoppelteNummern(rechnungen, vergeben) {
  const gesehen = new Set(vergeben);
  const behalten = [];
  const doppelt = [];
  for (const r of rechnungen) {
    const nr = r.status === 'erstellt' && typeof r.number === 'string' ? r.number.trim() : '';
    if (!nr) { behalten.push(r); continue; }
    if (gesehen.has(nr)) { doppelt.push(r); continue; }
    gesehen.add(nr);
    behalten.push(r);
  }
  return { behalten, doppelt };
}

/** Nummern abgeschlossener Rechnungen der Firma, die unter den gesuchten vorkommen (auch gelöschte Zeilen). */
async function vergebeneNummern(db, companyId, nummern) {
  const vergeben = new Set();
  for (const teil of stuecke([...new Set(nummern)], 1000)) {
    if (!teil.length) continue;
    const [rows] = await db.query(
      `SELECT number, final_number FROM invoices WHERE company_id = ? AND status = 'erstellt'
        AND (number IN (?) OR final_number IN (?))`, [companyId, teil, teil]);
    for (const r of rows) {
      if (r.number) vergeben.add(String(r.number).trim());
      if (r.final_number) vergeben.add(String(r.final_number).trim());
    }
  }
  return vergeben;
}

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

/**
 * Führt fn in einer Transaktion aus, mit Sperre auf die Firma (keine parallelen Importe,
 * keine gleichzeitigen Kunden über die Grenze). READ COMMITTED: Zählen nach der Sperre
 * sieht den neuesten bestätigten Stand.
 */
// Deadlocks (z. B. durch Trigger auf audit_log bei vielen gleichzeitigen Schreibern) sind kurzlebig:
// die Transaktion ist dann schon zurückgerollt und darf ohne Folgen neu laufen.
const WIEDERHOLBAR = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);
export const VERSUCHE = 3;

async function inTransaktion(pool, companyId, fn) {
  for (let versuch = 1; ; versuch++) {
    try {
      return await einmalInTransaktion(pool, companyId, fn);
    } catch (err) {
      if (!WIEDERHOLBAR.has(err?.code) || versuch >= VERSUCHE) throw err;
      await new Promise((r) => setTimeout(r, 25 * versuch + Math.floor(Math.random() * 25)));
    }
  }
}

async function einmalInTransaktion(pool, companyId, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.beginTransaction();
    const firma = await repo.firmaLesen(conn, companyId, { sperren: true });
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

    const teil = istTeil(request);

    const zaehle = async (db, ohneEinstellungen, plan) => {
      const vorhR = await vorhandeneIds(db, 'invoices', companyId, teile.rechnungen.map((r) => r.clientId));
      const vorhK = await vorhandeneIds(db, 'customers', companyId, teile.kunden.map((k) => k.clientId));
      const kandidaten = teile.rechnungen.filter((r) => !vorhR.has(r.clientId));
      const nummern = kandidaten.filter((r) => r.status === 'erstellt' && r.number).map((r) => r.number.trim());
      const { behalten, doppelt } = ohneDoppelteNummern(kandidaten, await vergebeneNummern(db, companyId, nummern));
      const alleK = teile.kunden.filter((k) => !vorhK.has(k.clientId));
      const stand = await grenzStand(db, companyId, plan);
      const ueberR = ueber(stand.rechnungen, behalten.length);
      const ueberK = ueber(stand.kunden, alleK.length);
      // teil=1: nur die ersten bis zur Grenze, der Rest bleibt draußen
      const neueR = teil && ueberR ? behalten.slice(0, frei(stand.rechnungen)) : behalten;
      const neueK = teil && ueberK ? alleK.slice(0, frei(stand.kunden)) : alleK;
      const antwort = {
        rechnungen: {
          neu: neueR.length,
          vorhanden: teile.rechnungen.length - kandidaten.length,
          doppelt: doppelt.length,
          ausgelassen: behalten.length - neueR.length,
          entwuerfe: neueR.filter((r) => r.status === 'entwurf').length,
          erstellt: neueR.filter((r) => r.status === 'erstellt').length,
        },
        kunden: { neu: neueK.length, vorhanden: teile.kunden.length - alleK.length, ausgelassen: alleK.length - neueK.length },
        doppelteNummern: doppelt.slice(0, 20).map((r) => r.number),
        einstellungen: ohneEinstellungen ? 'uebernommen' : 'behalten',
        originaleUebersprungen: teile.originale,
        fehler: teile.fehler.slice(0, 50),
        plan: stand.plan,
        teil,
        grenzeUeberschritten: ueberR || ueberK,
        grenze: {
          rechnungen: { ...stand.rechnungen, ueberschritten: ueberR, gewuenscht: behalten.length, frei: frei(stand.rechnungen) },
          kunden: { ...stand.kunden, ueberschritten: ueberK, gewuenscht: alleK.length, frei: frei(stand.kunden) },
        },
      };
      return { antwort, neueR, neueK, stand, ueberR: ueberR && !teil, ueberK: ueberK && !teil };
    };

    if (vorschau) {
      const firma = await repo.firmaLesen(pool, companyId);
      if (!firma) throw anfragefehler(404, 'no_company', 'Deine Firma wurde nicht gefunden.');
      return { vorschau: true, ...(await zaehle(pool, firma.settings === null, firma.plan)).antwort };
    }

    return inTransaktion(pool, companyId, async (conn, firma) => {
      const ohneEinstellungen = firma.settings === null;
      const { antwort, neueR, neueK, stand, ueberR, ueberK } = await zaehle(conn, ohneEinstellungen, firma.plan);
      // Ohne teil=1 alles oder nichts: über der Grenze wird nichts gespeichert
      if (ueberR) throw rechnungsGrenzeFehler(stand, antwort.grenze.rechnungen.gewuenscht);
      if (ueberK) throw kundenGrenzeFehler(stand, antwort.grenze.kunden.gewuenscht);

      const logos = new Map();
      const zeilen = [];
      for (const r of neueR) {
        const data = await rechnungAuslagern(conn, companyId, r.data, logos);
        const json = JSON.stringify(data);
        zeilen.push({
          werte: [ulid(), companyId, r.clientId, r.number, r.status, r.kind, r.issueDate, r.customerName, r.currency,
            r.totalGrossCents, json, 'import', r.finalizedAt, konto.user.id],
          groesse: json.length + 500,
        });
      }
      for (const teil of stueckeNachGroesse(zeilen, 200, 2 * MB)) {
        await conn.query(
          'INSERT INTO invoices (id, company_id, client_id, number, status, kind, issue_date, customer_name, currency, '
          + 'total_gross_cents, data, source, finalized_at, created_by) VALUES ?',
          [teil.map((z) => z.werte)],
        );
      }
      await kundenEinfuegen(conn, companyId, neueK);
      if (ohneEinstellungen) {
        const settings = await auslagern(conn, companyId, teile.settings, PFADE_EINSTELLUNGEN);
        await conn.query('UPDATE companies SET settings = ?, settings_version = 1 WHERE id = ? AND settings IS NULL',
          [JSON.stringify(settings), companyId]);
      }
      await protokoll(conn, konto, 'import.sicherung', {
        rechnungen: antwort.rechnungen, kunden: antwort.kunden, einstellungen: antwort.einstellungen, teil,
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

    const teil = istTeil(request);
    /** Neue Zeilen (Reihenfolge der Datei) und was davon übernommen wird (teil=1: bis zur Grenze). */
    const auswahl = (vorhanden, stand) => {
      const alle = zeilen.filter((z) => !vorhanden.has(z.clientId));
      const zuViel = ueber(stand.kunden, alle.length);
      return { alle, neue: teil && zuViel ? alle.slice(0, frei(stand.kunden)) : alle, zuViel };
    };

    const antwortVon = (vorhanden, stand) => {
      const { alle, neue, zuViel } = auswahl(vorhanden, stand);
      return {
        format,
        zeilen: csv.datensaetze.length,
        neu: neue.length,
        vorhanden: zeilen.length - alle.length,
        ausgelassen: alle.length - neue.length,
        kunden: kunden.slice(0, VORSCHAU_KUNDEN),
        fehler: fehler.slice(0, 200),
        plan: stand.plan,
        teil,
        grenzeUeberschritten: zuViel,
        grenze: stand.kunden.grenze,
        anzahl: stand.kunden.anzahl,
        frei: frei(stand.kunden),
        gewuenscht: alle.length,
      };
    };

    if (istVorschau(request)) {
      const firma = await repo.firmaLesen(pool, companyId);
      if (!firma) throw anfragefehler(404, 'no_company', 'Deine Firma wurde nicht gefunden.');
      const vorhanden = await vorhandeneIds(pool, 'customers', companyId, zeilen.map((z) => z.clientId));
      return { vorschau: true, ...antwortVon(vorhanden, await grenzStand(pool, companyId, firma.plan)) };
    }

    return inTransaktion(pool, companyId, async (conn, firma) => {
      const vorhanden = await vorhandeneIds(conn, 'customers', companyId, zeilen.map((z) => z.clientId));
      const stand = await grenzStand(conn, companyId, firma.plan);
      const { alle, neue, zuViel } = auswahl(vorhanden, stand);
      // Ohne teil=1 alles oder nichts: über der Grenze wird nichts gespeichert
      if (zuViel && !teil) throw kundenGrenzeFehler(stand, alle.length);
      await kundenEinfuegen(conn, companyId, neue);
      const antwort = antwortVon(vorhanden, stand);
      await protokoll(conn, konto, 'import.kunden', {
        format, zeilen: antwort.zeilen, neu: antwort.neu, vorhanden: antwort.vorhanden, ausgelassen: antwort.ausgelassen,
        fehler: fehler.length, kodierung: csv.kodierung,
      });
      return antwort;
    });
  });
}
