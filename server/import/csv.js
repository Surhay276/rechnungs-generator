// CSV lesen ohne Abhängigkeiten (TP14 Umzug).
// Kann: Trennzeichen ; , oder Tab (automatisch erkannt), Felder in Anführungszeichen
// mit "" als Escape und Zeilenumbrüchen im Feld, BOM, CRLF/LF/CR.
// Dekodierung: zuerst UTF-8 (streng), sonst Windows-1252 (Excel/Lexware unter Windows).

const UTF8_BOM = [0xef, 0xbb, 0xbf];

/**
 * Bytes zu Text. Gibt auch die erkannte Kodierung zurück.
 * @param {Uint8Array|Buffer|string} eingabe
 * @returns {{ text: string, kodierung: 'utf-8'|'windows-1252'|'utf-16le'|'text' }}
 */
export function dekodiere(eingabe) {
  if (typeof eingabe === 'string') return { text: eingabe.replace(/^﻿/, ''), kodierung: 'text' };
  const bytes = eingabe instanceof Uint8Array ? eingabe : new Uint8Array(eingabe);
  if (bytes.length >= 3 && UTF8_BOM.every((b, i) => bytes[i] === b)) {
    // Mit BOM ist es sicher UTF-8; kaputte Bytes werden ersetzt statt abgelehnt
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), kodierung: 'utf-8' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), kodierung: 'utf-16le' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), kodierung: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), kodierung: 'windows-1252' };
  }
}

/**
 * Erkennt das Trennzeichen an der ersten nicht leeren Zeile (Zeichen außerhalb von Anführungszeichen).
 * Bei Gleichstand gewinnt das Semikolon (deutsche Exporte), dann Tab, dann Komma.
 */
export function erkenneTrennzeichen(text) {
  const kandidaten = [';', '\t', ','];
  const zaehler = { ';': 0, '\t': 0, ',': 0 };
  let inQuote = false;
  let gesehen = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { inQuote = !inQuote; gesehen = true; continue; }
    if (!inQuote && (c === '\n' || c === '\r')) {
      if (gesehen) break; // erste Zeile mit Inhalt ist fertig
      continue;
    }
    if (inQuote) continue;
    if (c in zaehler) zaehler[c]++;
    if (c.trim()) gesehen = true;
  }
  let best = ';';
  for (const k of kandidaten) if (zaehler[k] > zaehler[best]) best = k;
  return best;
}

/**
 * Zerlegt CSV-Text in Datensätze.
 * Leere Zeilen werden übersprungen. `zeile` ist die Zeilennummer in der Datei (ab 1),
 * in der der Datensatz beginnt, damit Fehlermeldungen auf die richtige Zeile zeigen.
 * @param {string} text
 * @param {{ trennzeichen?: string }} [opts]
 * @returns {{ trennzeichen: string, zeilen: { zeile: number, felder: string[] }[] }}
 */
export function parseCsv(text, opts = {}) {
  const src = String(text).replace(/^﻿/, '');
  const sep = opts.trennzeichen ?? erkenneTrennzeichen(src);
  const zeilen = [];
  let felder = [];
  let feld = '';
  let inQuote = false;
  let feldBegonnen = false; // Feld hatte Inhalt oder Anführungszeichen
  let zeileNr = 1;
  let startZeile = 1;

  const feldEnde = () => { felder.push(feld); feld = ''; feldBegonnen = false; };
  const datensatzEnde = () => {
    feldEnde();
    // Ganz leere Zeilen (auch ";;;" ohne Inhalt) überspringen
    if (felder.some((f) => f.trim() !== '')) zeilen.push({ zeile: startZeile, felder });
    felder = [];
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuote) {
      if (c === '"') {
        if (src[i + 1] === '"') { feld += '"'; i++; } else inQuote = false;
      } else {
        if (c === '\n' || (c === '\r' && src[i + 1] !== '\n')) zeileNr++;
        feld += c;
      }
      continue;
    }
    if (c === '"' && !feldBegonnen) { feld = ''; inQuote = true; feldBegonnen = true; continue; }
    if (c === sep) { feldEnde(); continue; }
    if (c === '\r' || c === '\n') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      datensatzEnde();
      zeileNr++;
      startZeile = zeileNr;
      continue;
    }
    // Text nach dem schließenden Anführungszeichen (unsauberes CSV) wird angehängt
    feld += c;
    if (c !== ' ' && c !== '\t') feldBegonnen = true;
  }
  if (feld !== '' || felder.length || feldBegonnen) datensatzEnde();
  return { trennzeichen: sep, zeilen };
}

/**
 * Bytes oder Text einlesen: Kopfzeile + Datensätze als Objekte.
 * @returns {{ kodierung: string, trennzeichen: string, kopf: string[], datensaetze: { zeile: number, werte: string[] }[] }}
 */
export function leseCsv(eingabe) {
  const { text, kodierung } = dekodiere(eingabe);
  const { trennzeichen, zeilen } = parseCsv(text);
  const [kopfZeile, ...rest] = zeilen;
  const kopf = (kopfZeile?.felder ?? []).map((k) => k.trim());
  return {
    kodierung,
    trennzeichen,
    kopf,
    datensaetze: rest.map((z) => ({ zeile: z.zeile, werte: z.felder })),
  };
}
