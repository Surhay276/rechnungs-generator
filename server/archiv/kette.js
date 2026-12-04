// Änderungsprotokoll des Archivs als Hash-Kette je Firma (Tabelle archive_log).
// Jeder Eintrag enthält die Prüfsumme seines Vorgängers. Wird ein Eintrag
// verändert, eingefügt oder entfernt, passt die Kette ab dieser Stelle nicht mehr.
import { anfragefehler } from '../lib/fehler.js';
import { kanonischesJson, sha256Hex } from './kanonisch.js';

/** Vorgänger des ersten Eintrags. */
export const NULL_HASH = '0'.repeat(64);

const text = (v) => (v === null || v === undefined ? '' : String(v));

/** Zeitpunkt als ISO-Text mit Millisekunden (UTC). */
function isoZeit(createdAt) {
  const d = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(d.getTime())) throw new TypeError('Ungültiger Zeitpunkt im Protokoll.');
  return d.toISOString();
}

/**
 * Prüfsumme eines Protokolleintrags. Feste Reihenfolge, Trenner "\n", null als leerer Text.
 * details ist der gespeicherte Text (oder null), nicht das Objekt.
 */
export function eintragHash({ prev, seq, createdAt, userId, action, invoiceId, details }) {
  const teile = [text(prev), String(seq), isoZeit(createdAt), text(userId), text(action), text(invoiceId), text(details)];
  return sha256Hex(teile.join('\n'));
}

/** details als gespeicherter Text: kanonisches JSON oder null. */
export function detailsText(details) {
  return details === null || details === undefined ? null : kanonischesJson(details);
}

/** Zeitpunkt auf ganze Millisekunden (DATETIME(3) speichert nicht mehr). */
function aufMillisekunden(jetzt) {
  const d = jetzt instanceof Date ? jetzt : new Date(jetzt);
  if (Number.isNaN(d.getTime())) throw new TypeError('Ungültiger Zeitpunkt für das Protokoll.');
  return new Date(Math.trunc(d.getTime()));
}

/**
 * Hängt einen Eintrag an die Kette der Firma an. Sperrt dafür die Firmenzeile,
 * damit gleichzeitige Einträge nacheinander laufen (seq lückenlos).
 * Sollte in einer Transaktion laufen (repo.inTransaktion).
 * @returns {Promise<{ seq: number, sha256: string }>}
 */
export async function anhaengen(conn, { companyId, userId = null, action, invoiceId = null, details = null, jetzt = new Date() }) {
  if (typeof action !== 'string' || !action || action.length > 64) throw new TypeError('Ungültige Aktion für das Protokoll.');
  const [firma] = await conn.query('SELECT id FROM companies WHERE id = ? FOR UPDATE', [companyId]);
  if (!firma.length) throw anfragefehler(404, 'not_found', 'Die Firma wurde nicht gefunden.');

  const [letzte] = await conn.query(
    'SELECT seq, sha256 FROM archive_log WHERE company_id = ? ORDER BY seq DESC LIMIT 1',
    [companyId],
  );
  const seq = letzte.length ? Number(letzte[0].seq) + 1 : 1;
  const prev = letzte.length ? letzte[0].sha256 : NULL_HASH;
  const createdAt = aufMillisekunden(jetzt);
  const gespeichert = detailsText(details);
  const sha256 = eintragHash({ prev, seq, createdAt, userId, action, invoiceId, details: gespeichert });

  await conn.query(
    `INSERT INTO archive_log (company_id, seq, created_at, user_id, action, invoice_id, details, prev_sha256, sha256)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [companyId, seq, createdAt, userId ?? null, action, invoiceId ?? null, gespeichert, prev, sha256],
  );
  return { seq, sha256 };
}

/**
 * Rechnet die Kette der Firma nach.
 * Erkennt: veränderte Einträge (eigene Prüfsumme passt nicht), unterbrochene
 * Verkettung (prev_sha256 passt nicht zum Vorgänger) und fehlende Nummern (seq).
 * Hinweis: Das Entfernen der letzten Einträge erkennt die Kette allein nicht;
 * dafür vergleicht festschreiben.pruefen die Rechnungen mit dem Protokoll.
 * @returns {Promise<{ ok: boolean, eintraege: number, fehler: { seq: number, grund: string }[] }>}
 */
export async function pruefen(conn, companyId) {
  const [zeilen] = await conn.query(
    `SELECT seq, created_at, user_id, action, invoice_id, details, prev_sha256, sha256
       FROM archive_log WHERE company_id = ? ORDER BY seq`,
    [companyId],
  );
  return ketteNachrechnen(zeilen);
}

/** Prüft gelesene Zeilen (aufsteigend nach seq). Reine Funktion, auch für Tests ohne Datenbank. */
export function ketteNachrechnen(zeilen) {
  const fehler = [];
  let erwartetSeq = 1;
  let vorgaenger = NULL_HASH;
  for (const z of zeilen) {
    const seq = Number(z.seq);
    if (seq !== erwartetSeq) {
      fehler.push({
        seq,
        grund: seq > erwartetSeq
          ? `Protokolleintrag fehlt: Nummer ${erwartetSeq}${seq - erwartetSeq > 1 ? ` bis ${seq - 1}` : ''}.`
          : 'Protokollnummer doppelt oder in falscher Reihenfolge.',
      });
    }
    if (z.prev_sha256 !== vorgaenger) {
      fehler.push({ seq, grund: 'Verkettung unterbrochen: Der Verweis auf den vorherigen Eintrag passt nicht.' });
    }
    let berechnet;
    try {
      berechnet = eintragHash({
        prev: z.prev_sha256, seq, createdAt: z.created_at, userId: z.user_id,
        action: z.action, invoiceId: z.invoice_id, details: z.details,
      });
    } catch {
      berechnet = null;
    }
    if (berechnet !== z.sha256) {
      fehler.push({ seq, grund: 'Prüfsumme passt nicht: Der Eintrag wurde nachträglich verändert.' });
    }
    vorgaenger = z.sha256;
    erwartetSeq = seq + 1;
  }
  return { ok: fehler.length === 0, eintraege: zeilen.length, fehler };
}

function detailsLesen(text) {
  if (text === null || text === undefined) return null;
  try {
    return JSON.parse(Buffer.isBuffer(text) ? text.toString('utf8') : text);
  } catch {
    return text; // Unlesbares nicht verstecken, sondern als Text zeigen
  }
}

/**
 * Protokolleinträge, neueste zuerst, details geparst.
 * @param {{ limit?: number, vorSeq?: number }} [optionen] limit 1 bis 100000 (Standard 50), vorSeq: nur ältere Einträge
 * @returns {Promise<{ seq, createdAt: Date, userId, action, invoiceId, details, prevSha256, sha256 }[]>}
 */
export async function liste(conn, companyId, { limit = 50, vorSeq } = {}) {
  const n = Math.min(100_000, Math.max(1, Number.isInteger(Number(limit)) ? Number(limit) : 50));
  const bedingung = Number.isInteger(Number(vorSeq)) && vorSeq !== null && vorSeq !== undefined && vorSeq !== '';
  const [zeilen] = await conn.query(
    `SELECT seq, created_at, user_id, action, invoice_id, details, prev_sha256, sha256
       FROM archive_log WHERE company_id = ?${bedingung ? ' AND seq < ?' : ''}
      ORDER BY seq DESC LIMIT ?`,
    bedingung ? [companyId, Number(vorSeq), n] : [companyId, n],
  );
  return zeilen.map((z) => ({
    seq: Number(z.seq),
    createdAt: z.created_at,
    userId: z.user_id,
    action: z.action,
    invoiceId: z.invoice_id,
    details: detailsLesen(z.details),
    prevSha256: z.prev_sha256,
    sha256: z.sha256,
  }));
}
