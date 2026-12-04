// Originale der Rechnung als Datei (PDF und XML) im GoBD-Archiv (Phase E, TP16).
// Die Bytes werden genau so gespeichert und ausgeliefert, wie der Browser sie erzeugt hat.
// Jede Art einmal je Rechnung (uq_invoice_documents_kind), danach nur noch lesen.
// Alle Abfragen sind auf company_id beschränkt.
import { anfragefehler } from '../lib/fehler.js';
import { ulid } from '../lib/ids.js';
import { sha256Hex } from './kanonisch.js';
import { anhaengen } from './kette.js';
import { dateiname as dateinameAusNummer } from './festschreiben.js';

export const MAX_DATEI = 10 * 1024 * 1024; // 10 MB je Datei

export const ARTEN = Object.freeze({
  pdf: { mime: 'application/pdf', endung: 'pdf' },
  xml: { mime: 'application/xml', endung: 'xml' },
  json: { mime: 'application/json', endung: 'json' }, // nur lesen: legt festschreiben.js an
});

const SHA_MUSTER = /^[0-9a-f]{64}$/;

/** Dateiname ohne Pfad, Steuerzeichen und Zeichen, die in Dateisystemen stören; höchstens 200 Zeichen. */
export function dateinameBereinigen(name, ersatz) {
  let n = typeof name === 'string' ? name : '';
  n = n.split(/[\\/]/).pop() ?? '';
  n = n.normalize('NFC').replace(/[\u0000-\u001f\u007f"*:<>?|]/g, '_').replace(/\s+/g, ' ').trim();
  n = n.replace(/^\.+/, '');
  if (!n) n = ersatz;
  if (n.length > 200) {
    const punkt = n.lastIndexOf('.');
    const endung = punkt > 0 && n.length - punkt <= 10 ? n.slice(punkt) : '';
    n = n.slice(0, 200 - endung.length) + endung;
  }
  return n;
}

function pruefeArt(art, { lesen = false } = {}) {
  if (art === 'pdf' || art === 'xml' || (lesen && art === 'json')) return ARTEN[art];
  throw anfragefehler(400, 'invalid_kind', 'Die Dateiart ist ungültig. Erlaubt sind pdf und xml.');
}

/** Prüft die ersten Bytes: PDF beginnt mit %PDF-, XML mit <?xml oder < (UTF-8-BOM und Leerraum davor erlaubt). */
function inhaltPasst(art, bytes) {
  if (art === 'pdf') return bytes.subarray(0, 5).toString('latin1') === '%PDF-';
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  while (i < bytes.length && i < 1024 && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i++;
  return bytes[i] === 0x3c; // '<'
}

/**
 * Legt das Original einer abgeschlossenen Rechnung ab. conn muss in einer Transaktion laufen.
 * Idempotent: gleiche Datei noch einmal → ok (neu: false); andere Datei → 409 already_archived.
 * @returns {Promise<{ neu: boolean, art: string, sha256: string, size: number, dateiname: string }>}
 */
export async function dateiAblegen(conn, { companyId, userId = null, clientId, art, bytes, sha256, dateiname, jetzt = new Date() }) {
  const typ = pruefeArt(art);
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    throw anfragefehler(400, 'empty_file', 'Die Datei ist leer.');
  }
  if (bytes.length > MAX_DATEI) {
    throw anfragefehler(413, 'file_too_large', 'Die Datei ist zu groß. Erlaubt sind höchstens 10 MB.', { grenze: MAX_DATEI });
  }
  const erwartet = typeof sha256 === 'string' ? sha256.trim().toLowerCase() : '';
  if (!SHA_MUSTER.test(erwartet)) {
    throw anfragefehler(400, 'checksum_missing', 'Die Prüfsumme (SHA-256) fehlt oder ist ungültig.');
  }
  const ist = sha256Hex(bytes);
  if (ist !== erwartet) {
    throw anfragefehler(400, 'checksum_mismatch', 'Die Prüfsumme passt nicht zur Datei. Die Datei wurde unterwegs verändert, versuche es noch einmal.');
  }
  if (!inhaltPasst(art, bytes)) {
    throw anfragefehler(400, 'invalid_file', art === 'pdf' ? 'Die Datei ist kein PDF.' : 'Die Datei ist kein XML.');
  }

  // Firma zuerst sperren (gleiche Reihenfolge wie beim Abschluss: Firma, dann Rechnung), dann die Rechnung.
  await conn.query('SELECT id FROM companies WHERE id = ? FOR UPDATE', [companyId]);
  const [[rechnung]] = await conn.query(
    `SELECT id, status, number, final_number FROM invoices
      WHERE company_id = ? AND client_id = ? AND deleted_at IS NULL FOR UPDATE`,
    [companyId, clientId],
  );
  if (!rechnung) throw anfragefehler(404, 'not_found', 'Nicht gefunden.');
  if (rechnung.status !== 'erstellt') {
    throw anfragefehler(409, 'not_finalized', 'Die Rechnung ist noch nicht abgeschlossen. Archiviert werden nur abgeschlossene Rechnungen.');
  }

  const [[vorhanden]] = await conn.query(
    'SELECT sha256, size, filename FROM invoice_documents WHERE company_id = ? AND invoice_id = ? AND kind = ?',
    [companyId, rechnung.id, art],
  );
  if (vorhanden) {
    if (vorhanden.sha256 === ist) {
      return { neu: false, art, sha256: ist, size: Number(vorhanden.size), dateiname: vorhanden.filename };
    }
    throw anfragefehler(409, 'already_archived',
      'Für diese Rechnung ist schon eine andere Datei archiviert. Das Original lässt sich nicht ersetzen.',
      { sha256: vorhanden.sha256 });
  }

  const nummer = rechnung.final_number ?? rechnung.number ?? clientId;
  const name = dateinameBereinigen(dateiname, dateinameAusNummer(nummer, typ.endung));
  await conn.query(
    `INSERT INTO invoice_documents (id, company_id, invoice_id, kind, filename, mime, size, sha256, content, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [ulid(jetzt.getTime()), companyId, rechnung.id, art, name, typ.mime, bytes.length, ist, bytes, userId, jetzt],
  );
  await anhaengen(conn, {
    companyId, userId, action: 'dokument.abgelegt', invoiceId: rechnung.id,
    details: { art, dateiname: name, nummer, sha256: ist, size: bytes.length }, jetzt,
  });
  return { neu: true, art, sha256: ist, size: bytes.length, dateiname: name };
}

/**
 * Liest ein Original (pdf, xml oder json) einer Rechnung der Firma.
 * @returns {Promise<{ bytes: Buffer, dateiname: string, mime: string, sha256: string } | null>}
 */
export async function dateiLesen(conn, { companyId, clientId, art }) {
  pruefeArt(art, { lesen: true });
  const [[z]] = await conn.query(
    `SELECT d.content, d.filename, d.mime, d.sha256
       FROM invoice_documents d
       JOIN invoices i ON i.id = d.invoice_id AND i.company_id = d.company_id
      WHERE d.company_id = ? AND i.client_id = ? AND d.kind = ?`,
    [companyId, clientId, art],
  );
  if (!z) return null;
  const bytes = Buffer.isBuffer(z.content) ? z.content : Buffer.from(z.content);
  return { bytes, dateiname: z.filename, mime: z.mime, sha256: z.sha256 };
}
