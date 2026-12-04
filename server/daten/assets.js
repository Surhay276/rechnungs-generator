// Große Bilder (Logo als data:-URL) nur einmal je Firma speichern (Tabelle company_assets).
// Beim Speichern: Bild auslagern und durch "asset:sha256:<hex>" ersetzen.
// Beim Lesen: wieder einsetzen. Andere Felder bleiben unberührt.
import { createHash } from 'node:crypto';

export const REF_PREFIX = 'asset:sha256:';
const DATA_URL = /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/]+=*$/i;
const REF = /^asset:sha256:([0-9a-f]{64})$/;
/** Kleine Bilder lohnen das Auslagern nicht. */
export const MIN_BYTES = 1024;

// Stellen, an denen die App ein Logo ablegt: Einstellungen und eingefrorene Firmendaten einer Rechnung.
export const PFADE_EINSTELLUNGEN = [['company', 'logo']];
export const PFADE_RECHNUNG = [['snapshot', 'company', 'logo']];

function lesen(obj, pfad) {
  let o = obj;
  for (const k of pfad) {
    if (o === null || typeof o !== 'object') return undefined;
    o = o[k];
  }
  return o;
}

function setzen(obj, pfad, wert) {
  let o = obj;
  for (const k of pfad.slice(0, -1)) o = o[k];
  o[pfad.at(-1)] = wert;
}

/**
 * Lagert Bilder an den Pfaden aus. Gibt eine Kopie zurück (oder das Original, wenn nichts zu tun war).
 * @param {object} conn mysql2-Pool oder Verbindung
 */
export async function auslagern(conn, companyId, obj, pfade) {
  let kopie = obj;
  for (const pfad of pfade) {
    const wert = lesen(kopie, pfad);
    if (typeof wert !== 'string' || wert.length < MIN_BYTES || !DATA_URL.test(wert)) continue;
    const hash = createHash('sha256').update(wert, 'ascii').digest('hex');
    await conn.query(
      'INSERT IGNORE INTO company_assets (company_id, sha256, data, bytes, created_at) VALUES (?, ?, ?, ?, ?)',
      [companyId, hash, wert, wert.length, new Date()],
    );
    if (kopie === obj) kopie = structuredClone(obj);
    setzen(kopie, pfad, REF_PREFIX + hash);
  }
  return kopie;
}

/** Setzt ausgelagerte Bilder wieder ein. Fehlt ein Eintrag, bleibt das Feld leer. */
export async function einsetzen(conn, companyId, obj, pfade) {
  if (obj === null || typeof obj !== 'object') return obj;
  let kopie = obj;
  for (const pfad of pfade) {
    const wert = lesen(kopie, pfad);
    const m = typeof wert === 'string' ? REF.exec(wert) : null;
    if (!m) continue;
    const [zeilen] = await conn.query(
      'SELECT data FROM company_assets WHERE company_id = ? AND sha256 = ?', [companyId, m[1]],
    );
    if (kopie === obj) kopie = structuredClone(obj);
    setzen(kopie, pfad, zeilen[0]?.data ?? '');
  }
  return kopie;
}
