// Festschreibung abgeschlossener Rechnungen (GoBD, TP15).
// Beim Abschluss wird das Original der Rechnungsdaten als kanonisches JSON
// abgelegt (invoice_documents, kind 'json'), dessen SHA-256 in
// invoices.content_sha256 geschrieben und die Nummer als final_number
// eindeutig je Firma vergeben. Jeder Schritt steht im Änderungsprotokoll (kette.js).
import { ulid } from '../lib/ids.js';
import { anfragefehler } from '../lib/fehler.js';
import { inTransaktion, jsonLesen } from '../daten/repo.js';
import { DEFAULT_NUMBER_FORMAT } from '../../shared/numbering.js';
import { kanonischesJson, sha256Hex, gleicherInhalt } from './kanonisch.js';
import * as kette from './kette.js';
import { buchen } from './nummernkreis.js';

export const NUMMER_MAX = 64;

/** Rechnungsnummer aus den Daten: getrimmt, leer → null. */
export function nummerAus(data) {
  const n = data?.number;
  if (typeof n !== 'string' && typeof n !== 'number') return null;
  const s = String(n).trim();
  return s || null;
}

/** Dateiname aus der Rechnungsnummer: nur Buchstaben, Ziffern, Punkt, Minus, Unterstrich. */
export function dateiname(nummer, endung) {
  let basis = String(nummer ?? '').normalize('NFC').replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^[._]+/, '');
  basis = [...basis].slice(0, 150).join('');
  return `${basis || 'rechnung'}.${endung}`;
}

/** Bytes des JSON-Originals: UTF-8 des kanonischen JSON. */
export function originalBytes(data) {
  return Buffer.from(kanonischesJson(data), 'utf8');
}

const istDoppelteNummer = (err) =>
  err?.code === 'ER_DUP_ENTRY' && /uq_invoices_final_number/.test(String(err.sqlMessage ?? err.message ?? ''));

/**
 * Schreibt eine abgeschlossene Rechnung fest. Läuft in der Abschluss-Transaktion
 * direkt nach dem Speichern der Zeile mit status 'erstellt'.
 * @param {object} conn Verbindung in einer Transaktion
 * @param {{ companyId: string, userId?: string|null, invoiceId: string, data: object, settings?: object, jetzt?: Date, nachgeholt?: boolean }} p
 * @returns {Promise<{ sha256: string, nummer: string, nummernkreis: object|null }>}
 */
export async function festschreiben(conn, { companyId, userId = null, invoiceId, data, settings = null, jetzt = new Date(), nachgeholt = false }) {
  const nummer = nummerAus(data);
  if (!nummer) throw anfragefehler(400, 'number_missing', 'Die Rechnung braucht eine Rechnungsnummer, bevor du sie abschließt.');
  if ([...nummer].length > NUMMER_MAX) {
    throw anfragefehler(400, 'number_too_long', `Die Rechnungsnummer darf höchstens ${NUMMER_MAX} Zeichen haben.`);
  }

  // Firma zuerst sperren (gleiche Reihenfolge wie der Abschluss in server/daten): Festschreibungen laufen nacheinander
  const [firma] = await conn.query('SELECT id FROM companies WHERE id = ? FOR UPDATE', [companyId]);
  if (!firma.length) throw anfragefehler(404, 'not_found', 'Die Firma wurde nicht gefunden.');

  // 1. Original-Bytes und Prüfsumme
  const bytes = originalBytes(data);
  const sha256 = sha256Hex(bytes);

  // 2. Nummer und Prüfsumme in die Rechnung (nur einmal, nur abgeschlossen)
  let r;
  try {
    [r] = await conn.query(
      `UPDATE invoices SET final_number = ?, content_sha256 = ?
        WHERE id = ? AND company_id = ? AND status = 'erstellt' AND content_sha256 IS NULL`,
      [nummer, sha256, invoiceId, companyId],
    );
  } catch (err) {
    if (istDoppelteNummer(err)) {
      throw anfragefehler(409, 'number_taken',
        `Die Rechnungsnummer ${nummer} ist schon vergeben. Bitte wähle eine andere Nummer.`, { nummer });
    }
    throw err;
  }
  if (r.affectedRows !== 1) {
    throw anfragefehler(409, 'not_finalizable', 'Die Rechnung ist nicht abgeschlossen oder schon festgeschrieben.');
  }

  // 3. Original ablegen
  await conn.query(
    `INSERT INTO invoice_documents (id, company_id, invoice_id, kind, filename, mime, size, sha256, content, created_by, created_at)
     VALUES (?, ?, ?, 'json', ?, 'application/json', ?, ?, ?, ?, ?)`,
    [ulid(jetzt.getTime()), companyId, invoiceId, dateiname(nummer, 'json'), bytes.length, sha256, bytes, userId ?? null, jetzt],
  );

  // 4. Nummernkreis buchen und protokollieren
  const numberFormat = settings?.numberFormat ?? DEFAULT_NUMBER_FORMAT;
  const isoDatum = typeof data?.date === 'string' ? data.date : null;
  const nummernkreis = await buchen(conn, { companyId, nummer, numberFormat, isoDatum, jetzt });

  const details = { nummer, sha256, serie: nummernkreis?.serie ?? null, seq: nummernkreis?.seq ?? null };
  if (nachgeholt) details.nachgeholt = true;
  await kette.anhaengen(conn, { companyId, userId, action: 'rechnung.festgeschrieben', invoiceId, details, jetzt });
  if (nummernkreis?.luecken?.length) {
    await kette.anhaengen(conn, {
      companyId, userId, action: 'nummernkreis.luecke', invoiceId,
      details: { serie: nummernkreis.serie, fehlend: nummernkreis.luecken }, jetzt,
    });
  }
  return { sha256, nummer, nummernkreis };
}

const istPool = (conn) => typeof conn?.getConnection === 'function';

/**
 * Schreibt Rechnungen fest, die vor Phase E abgeschlossen wurden (status 'erstellt',
 * content_sha256 NULL). Reihenfolge: Abschlusszeit, damit der Nummernkreis stimmt.
 * Mit einem Pool läuft jede Rechnung in einer eigenen Transaktion; mit einer
 * Verbindung in deren Transaktion. Rechnungen, die sich nicht festschreiben lassen
 * (ohne Nummer, Nummer doppelt), bleiben offen und erscheinen in pruefen().
 * @returns {Promise<number>} Anzahl festgeschriebener Rechnungen
 */
export async function nachholen(conn, companyId) {
  const [offen] = await conn.query(
    `SELECT id FROM invoices
      WHERE company_id = ? AND status = 'erstellt' AND content_sha256 IS NULL AND deleted_at IS NULL
      ORDER BY finalized_at IS NULL, finalized_at, created_at, id`,
    [companyId],
  );
  let anzahl = 0;
  for (const { id } of offen) {
    const eine = async (c) => {
      const [[firma]] = await c.query('SELECT settings FROM companies WHERE id = ? FOR UPDATE', [companyId]);
      if (!firma) return false;
      const [[z]] = await c.query(
        `SELECT id, data, created_by FROM invoices
          WHERE id = ? AND company_id = ? AND status = 'erstellt' AND content_sha256 IS NULL FOR UPDATE`,
        [id, companyId],
      );
      if (!z) return false; // inzwischen von einer anderen Anfrage festgeschrieben
      await festschreiben(c, {
        companyId, userId: z.created_by ?? null, invoiceId: z.id, data: jsonLesen(z.data),
        settings: jsonLesen(firma.settings), jetzt: new Date(), nachgeholt: true,
      });
      return true;
    };
    try {
      if (await (istPool(conn) ? inTransaktion(conn, eine) : eine(conn))) anzahl++;
    } catch (err) {
      // Fachliche Fehler (400/409): Rechnung bleibt offen, pruefen() meldet sie
      if (!err?.statusCode) throw err;
    }
  }
  return anzahl;
}

/** Liest die Dokumente der Firma seitenweise mit Inhalt (begrenzter Speicher). */
async function* dokumenteLesen(conn, companyId, seite = 50) {
  let nachId = '';
  for (;;) {
    const [zeilen] = await conn.query(
      `SELECT id, invoice_id, kind, filename, size, sha256, content FROM invoice_documents
        WHERE company_id = ? AND id > ? ORDER BY id LIMIT ?`,
      [companyId, nachId, seite],
    );
    for (const z of zeilen) yield z;
    if (zeilen.length < seite) return;
    nachId = zeilen[zeilen.length - 1].id;
  }
}

/**
 * Prüft das Archiv der Firma:
 * - jedes Dokument: SHA-256 der Bytes = gespeicherte sha256, Größe stimmt
 * - jede festgeschriebene Rechnung: json-Original vorhanden, dessen Prüfsumme = content_sha256,
 *   kanonisch gleich mit invoices.data, Nummer = final_number, status noch 'erstellt', nicht gelöscht,
 *   Protokolleintrag 'rechnung.festgeschrieben' mit derselben Prüfsumme
 * - abgeschlossene Rechnungen ohne Festschreibung
 * - die Hash-Kette des Protokolls (kette.pruefen)
 * @returns {Promise<{ ok, rechnungen: number, dokumente: number, kette: { ok, eintraege }, fehler: { art, clientId?, nummer?, seq?, grund }[] }>}
 */
export async function pruefen(conn, companyId) {
  const fehler = [];
  const [rechnungen] = await conn.query(
    `SELECT id, client_id, number, final_number, status, content_sha256, data, deleted_at FROM invoices
      WHERE company_id = ? AND (content_sha256 IS NOT NULL OR final_number IS NOT NULL OR status = 'erstellt')
      ORDER BY id`,
    [companyId],
  );
  const rechnungNach = new Map(rechnungen.map((z) => [z.id, z]));
  const ort = (z) => ({ clientId: z?.client_id ?? undefined, nummer: z?.final_number ?? z?.number ?? undefined });

  // Dokumente: Bytes gegen gespeicherte Prüfsumme; json-Originale für den Vergleich merken
  const originale = new Map(); // invoice_id → { sha256, ist, data | Fehler }
  let dokumente = 0;
  for await (const d of dokumenteLesen(conn, companyId)) {
    dokumente++;
    const bytes = Buffer.isBuffer(d.content) ? d.content : Buffer.from(d.content ?? '');
    const ist = sha256Hex(bytes);
    const z = rechnungNach.get(d.invoice_id);
    if (ist !== d.sha256) {
      fehler.push({ art: 'dokument', ...ort(z), grund: `Die Datei ${d.filename} (${d.kind}) wurde verändert: Die Prüfsumme passt nicht.` });
    } else if (Number(d.size) !== bytes.length) {
      fehler.push({ art: 'dokument', ...ort(z), grund: `Die Größe der Datei ${d.filename} (${d.kind}) passt nicht.` });
    }
    if (!z) {
      fehler.push({ art: 'dokument', grund: `Die Datei ${d.filename} (${d.kind}) gehört zu keiner abgeschlossenen Rechnung.` });
    }
    if (d.kind === 'json') {
      let data;
      try { data = JSON.parse(bytes.toString('utf8')); } catch { data = undefined; }
      originale.set(d.invoice_id, { sha256: d.sha256, ist, data, bytes });
    }
  }

  // Protokoll: Festschreibungen je Rechnung
  const [eintraege] = await conn.query(
    `SELECT invoice_id, details FROM archive_log
      WHERE company_id = ? AND action = 'rechnung.festgeschrieben' ORDER BY seq`,
    [companyId],
  );
  const protokolliert = new Map();
  for (const e of eintraege) {
    let det = null;
    try { det = JSON.parse(e.details); } catch { /* Kette meldet Veränderungen */ }
    if (e.invoice_id) protokolliert.set(e.invoice_id, det);
  }

  let festgeschrieben = 0;
  for (const z of rechnungen) {
    const wo = { art: 'rechnung', ...ort(z) };
    if (!z.content_sha256) {
      if (z.status === 'erstellt' && !z.deleted_at) {
        fehler.push({ ...wo, grund: 'Die Rechnung ist abgeschlossen, aber noch nicht festgeschrieben.' });
      } else if (z.final_number) {
        fehler.push({ ...wo, grund: 'Die Rechnung hat eine feste Nummer, aber keine Prüfsumme.' });
      }
      continue;
    }
    festgeschrieben++;
    if (z.status !== 'erstellt') fehler.push({ ...wo, grund: 'Der Status der festgeschriebenen Rechnung wurde geändert.' });
    if (z.deleted_at) fehler.push({ ...wo, grund: 'Die festgeschriebene Rechnung wurde als gelöscht markiert.' });

    const o = originale.get(z.id);
    if (!o) {
      fehler.push({ ...wo, grund: 'Das Original der Rechnungsdaten fehlt im Archiv.' });
    } else {
      if (o.sha256 !== z.content_sha256 || o.ist !== z.content_sha256) {
        fehler.push({ ...wo, grund: 'Die Prüfsumme der Rechnung passt nicht zum archivierten Original.' });
      }
      if (o.data === undefined) {
        fehler.push({ ...wo, grund: 'Das archivierte Original ist kein gültiges JSON.' });
      } else {
        let gespeichert;
        try { gespeichert = jsonLesen(z.data); } catch { gespeichert = undefined; }
        if (gespeichert === undefined || !gleicherInhalt(gespeichert, o.data)) {
          fehler.push({ ...wo, grund: 'Die gespeicherten Rechnungsdaten weichen vom archivierten Original ab.' });
        }
        if (nummerAus(o.data) !== z.final_number) {
          fehler.push({ ...wo, grund: 'Die Rechnungsnummer weicht vom archivierten Original ab.' });
        }
      }
    }

    const p = protokolliert.get(z.id);
    if (p === undefined) {
      fehler.push({ ...wo, grund: 'Im Protokoll fehlt der Eintrag zur Festschreibung.' });
    } else if (!p || p.sha256 !== z.content_sha256 || p.nummer !== z.final_number) {
      fehler.push({ ...wo, grund: 'Prüfsumme oder Nummer weichen vom Protokoll der Festschreibung ab.' });
    }
  }

  const k = await kette.pruefen(conn, companyId);
  for (const f of k.fehler) fehler.push({ art: 'kette', seq: f.seq, grund: f.grund });

  return {
    ok: fehler.length === 0,
    rechnungen: festgeschrieben,
    dokumente,
    kette: { ok: k.ok, eintraege: k.eintraege },
    fehler,
  };
}
