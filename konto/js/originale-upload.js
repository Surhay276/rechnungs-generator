// Originale (PDF und XML) aus der Gratis-App ins Cloud-Archiv hochladen.
// Die Gratis-App legt beim Abschließen einer Rechnung PDF und E-Rechnung in der IndexedDB
// 'rechnungen-originale' (Store 'originale') ab, siehe web/js/originals.js.
// Dieses Modul liest dort nur, schreibt nie. Erledigte Uploads merkt es sich in localStorage,
// damit nicht bei jedem Abgleich alles neu hochgeht.

export const DB_NAME = 'rechnungen-originale';
export const STORE = 'originale';
export const MERKER_KEY = 'saldwell-archiv-hochgeladen';

const ARTEN = {
  pdf: { mime: 'application/pdf', daten: 'pdf', name: 'pdfName', hash: 'pdfHash' },
  xml: { mime: 'application/xml', daten: 'xml', name: 'xmlName', hash: 'xmlHash' },
};

// Ablehnungen in dieser Sitzung (404, dauerhafte Fehler): nicht bei jedem Aufruf neu versuchen
const SITZUNG = new Set();

/**
 * Liest alle Einträge aus der IndexedDB der Gratis-App, nur lesend.
 * Gibt es die Datenbank noch nicht, wird sie nicht angelegt (sonst fehlte der Gratis-App später ihr Store).
 * @returns {Promise<object[]>}
 */
export function leseOriginale() {
  if (typeof indexedDB === 'undefined') return Promise.resolve([]);
  return new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(DB_NAME); } catch { resolve([]); return; }
    req.onupgradeneeded = () => {
      // Datenbank gab es nicht: Anlegen abbrechen, nichts zurück
      try { req.transaction.abort(); } catch { /* egal */ }
    };
    req.onerror = () => resolve([]);
    req.onblocked = () => resolve([]);
    req.onsuccess = () => {
      const db = req.result;
      const fertig = (wert) => { try { db.close(); } catch { /* egal */ } resolve(wert); };
      if (!db.objectStoreNames.contains(STORE)) { fertig([]); return; }
      try {
        const alle = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
        alle.onsuccess = () => fertig(Array.isArray(alle.result) ? alle.result : []);
        alle.onerror = () => fertig([]);
      } catch {
        fertig([]);
      }
    };
  });
}

/** Inhalt als Uint8Array (Uint8Array, ArrayBuffer, andere Views, Blob oder Text). */
async function alsBytes(wert) {
  if (wert == null) return null;
  if (typeof wert === 'string') return new TextEncoder().encode(wert);
  if (wert instanceof Uint8Array) return wert;
  if (wert instanceof ArrayBuffer) return new Uint8Array(wert);
  if (ArrayBuffer.isView(wert)) return new Uint8Array(wert.buffer, wert.byteOffset, wert.byteLength);
  if (typeof wert.arrayBuffer === 'function') return new Uint8Array(await wert.arrayBuffer());
  return null;
}

/** SHA-256 als Hex-Text (klein), per Web Crypto. */
export async function sha256Hex(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function leseMerker(speicher) {
  try {
    const m = JSON.parse(speicher?.getItem(MERKER_KEY) ?? 'null');
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  } catch {
    return {};
  }
}

function schreibeMerker(speicher, merker) {
  try { speicher?.setItem(MERKER_KEY, JSON.stringify(merker)); } catch { /* Speicher voll: nächstes Mal erneut */ }
}

async function fehlercode(antwort) {
  try {
    const daten = await antwort.json();
    return typeof daten?.code === 'string' ? daten.code : '';
  } catch {
    return '';
  }
}

/**
 * Lädt PDF- und XML-Originale abgeschlossener Rechnungen ins Archiv hoch.
 *
 * @param {object} [optionen]
 * @param {string} [optionen.apiBasis] Präfix vor /api (Standard: gleicher Ursprung)
 * @param {typeof fetch} [optionen.fetchFn]
 * @param {() => Promise<object[]>} [optionen.lesen] liefert die Einträge { id, pdf, pdfName, pdfHash, xml, xmlName, xmlHash }
 * @param {Iterable<string>} [optionen.abgeschlossen] nur diese Rechnungs-ids (z. B. status 'erstellt'); ohne: alle Einträge
 * @param {Storage|null} [optionen.speicher] für den Merker (Standard: localStorage)
 * @param {Set<string>} [optionen.sitzung] Ablehnungen dieser Sitzung (Standard: modulweit)
 * @returns {Promise<{ hochgeladen: string[], vorhanden: string[], spaeter: string[], uebersprungen: string[], fehler: string[], abgebrochen: boolean }>}
 *   Einträge jeweils als '<id>:<art>'.
 */
export async function originaleHochladen({
  apiBasis = '',
  fetchFn = globalThis.fetch,
  lesen = leseOriginale,
  abgeschlossen = null,
  speicher = globalThis.localStorage ?? null,
  sitzung = SITZUNG,
} = {}) {
  const ergebnis = { hochgeladen: [], vorhanden: [], spaeter: [], uebersprungen: [], fehler: [], abgebrochen: false };
  let eintraege;
  try { eintraege = await lesen(); } catch { return ergebnis; }
  if (!Array.isArray(eintraege) || !eintraege.length) return ergebnis;
  const nur = abgeschlossen ? new Set(abgeschlossen) : null;
  const merker = leseMerker(speicher);

  for (const e of eintraege) {
    const id = typeof e?.id === 'string' ? e.id : null;
    if (!id || (nur && !nur.has(id))) continue;
    for (const [art, k] of Object.entries(ARTEN)) {
      if (e[k.daten] == null) continue;
      const schluessel = `${id}:${art}`;
      const bytes = await alsBytes(e[k.daten]);
      if (!bytes || !bytes.byteLength) continue;
      const hash = typeof e[k.hash] === 'string' && /^[0-9a-f]{64}$/i.test(e[k.hash]) ? e[k.hash].toLowerCase() : await sha256Hex(bytes);
      if (merker[id]?.[art] === hash) continue; // schon erledigt
      if (sitzung.has(`${schluessel}:${hash}`)) { ergebnis.uebersprungen.push(schluessel); continue; }

      const dateiname = typeof e[k.name] === 'string' && e[k.name] ? e[k.name] : `${id}.${art}`;
      let antwort;
      try {
        antwort = await fetchFn(`${apiBasis}/api/archiv/${encodeURIComponent(id)}/dateien/${art}`, {
          method: 'PUT',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {
            'Content-Type': k.mime,
            Accept: 'application/json',
            'x-sha256': hash,
            'x-dateiname': encodeURIComponent(dateiname),
          },
          body: bytes,
        });
      } catch {
        ergebnis.fehler.push(schluessel);
        ergebnis.abgebrochen = true; // offline: später als Ganzes erneut
        return ergebnis;
      }

      const merke = () => {
        merker[id] = { ...merker[id], [art]: hash };
        schreibeMerker(speicher, merker);
      };
      if (antwort.ok) { merke(); ergebnis.hochgeladen.push(schluessel); continue; }
      if (antwort.status === 401 || antwort.status === 403) { ergebnis.abgebrochen = true; return ergebnis; }
      const code = await fehlercode(antwort);
      if (antwort.status === 409 && code === 'already_archived') {
        // Im Archiv liegt schon ein Original: das bleibt, hier nichts mehr zu tun
        merke();
        ergebnis.vorhanden.push(schluessel);
      } else if (antwort.status === 409 && code === 'not_finalized') {
        ergebnis.spaeter.push(schluessel); // Rechnung noch nicht abgeschlossen: beim nächsten Mal
      } else if (antwort.status === 404) {
        sitzung.add(`${schluessel}:${hash}`); // Rechnung (noch) nicht in der Cloud
        ergebnis.uebersprungen.push(schluessel);
      } else if (antwort.status >= 500) {
        ergebnis.fehler.push(schluessel);
      } else {
        sitzung.add(`${schluessel}:${hash}`); // z. B. checksum_mismatch: nicht im Takt wiederholen
        ergebnis.fehler.push(schluessel);
      }
    }
  }
  return ergebnis;
}
