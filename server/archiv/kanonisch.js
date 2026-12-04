// Kanonisches JSON und SHA-256 für das GoBD-Archiv.
// Gleiche Daten ergeben immer dieselben Bytes: Schlüssel rekursiv sortiert,
// keine Leerzeichen. Sonst gelten die Regeln von JSON.stringify (toJSON,
// undefined fällt in Objekten weg, in Listen wird es null, NaN/Infinity → null).
import { createHash } from 'node:crypto';

/**
 * JSON mit rekursiv sortierten Schlüsseln, ohne Leerzeichen.
 * BigInt wirft einen Fehler (Geldbeträge stehen in den Rechnungsdaten als Text oder Cent).
 * @param {unknown} wert
 * @returns {string}
 */
export function kanonischesJson(wert) {
  const text = serialisieren(wert, new Set());
  // Wie JSON.stringify(undefined): kein JSON-Wert. Für das Archiv ist das ein Fehler.
  if (text === undefined) throw new TypeError('Kein JSON-Wert (undefined, Funktion oder Symbol).');
  return text;
}

function serialisieren(wert, unterwegs) {
  if (typeof wert === 'bigint') throw new TypeError('BigInt lässt sich nicht als JSON speichern.');
  if (wert !== null && typeof wert === 'object' && typeof wert.toJSON === 'function') wert = wert.toJSON();
  if (typeof wert === 'bigint') throw new TypeError('BigInt lässt sich nicht als JSON speichern.');
  if (wert === null) return 'null';
  switch (typeof wert) {
    case 'string': return JSON.stringify(wert);
    case 'number': return Number.isFinite(wert) ? JSON.stringify(wert) : 'null';
    case 'boolean': return wert ? 'true' : 'false';
    case 'undefined':
    case 'function':
    case 'symbol': return undefined;
    default: break;
  }
  // Verpackte Grundwerte (new String, new Number, new Boolean) wie JSON.stringify
  if (wert instanceof String || wert instanceof Number || wert instanceof Boolean) {
    return serialisieren(wert.valueOf(), unterwegs);
  }
  if (unterwegs.has(wert)) throw new TypeError('Zirkuläre Struktur lässt sich nicht als JSON speichern.');
  unterwegs.add(wert);
  let text;
  if (Array.isArray(wert)) {
    text = `[${wert.map((x) => serialisieren(x, unterwegs) ?? 'null').join(',')}]`;
  } else {
    const teile = [];
    // Sortierung nach UTF-16-Code-Einheiten (Standard von Array.prototype.sort): stabil und sprachunabhängig
    for (const schluessel of Object.keys(wert).sort()) {
      const v = serialisieren(wert[schluessel], unterwegs);
      if (v !== undefined) teile.push(`${JSON.stringify(schluessel)}:${v}`);
    }
    text = `{${teile.join(',')}}`;
  }
  unterwegs.delete(wert);
  return text;
}

/**
 * SHA-256 als Hex-Text (64 Zeichen, klein). Text wird als UTF-8 gehasht.
 * @param {Buffer|Uint8Array|string} bytes
 */
export function sha256Hex(bytes) {
  return createHash('sha256').update(typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes).digest('hex');
}

/** true, wenn a und b kanonisch gleich sind (Schlüsselreihenfolge egal). */
export function gleicherInhalt(a, b) {
  try {
    return kanonischesJson(a) === kanonischesJson(b);
  } catch {
    return false;
  }
}
