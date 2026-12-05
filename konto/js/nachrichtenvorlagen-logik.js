// Reine Logik der Nachrichtenvorlagen (ohne DOM, auch in Node testbar).
// Vorlagen speichern Betreff und Text mit Platzhaltern. Beim Einsetzen ersetzt der Browser sie durch
// die Werte der Rechnung, beim Speichern werden konkrete Werte wieder zu Platzhaltern.

/** Erlaubte Platzhalter (Reihenfolge = Vorrang, wenn zwei Werte gleich sind). */
export const PLATZHALTER = Object.freeze(['nummer', 'kunde', 'betrag', 'faellig', 'firma']);

export const MAX_NAME = 60;
export const MAX_BETREFF = 200;
export const MAX_TEXT = 5000;
export const MAX_VORLAGEN = 20;

const MUSTER = new RegExp(`\\{(${PLATZHALTER.join('|')})\\}`, 'g');
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Wert als Text, leer bei fehlendem Wert. */
const text = (w) => (w === undefined || w === null ? '' : String(w).trim());

/**
 * Platzhalter durch Werte ersetzen. Fehlt ein Wert, bleibt der Platzhalter stehen,
 * damit er im Feld auffällt und nicht still ein Loch im Text entsteht.
 */
export function einsetzen(vorlage, werte = {}) {
  return String(vorlage ?? '').replace(MUSTER, (ganz, schluessel) => text(werte[schluessel]) || ganz);
}

/**
 * Konkrete Werte zurück in Platzhalter wandeln (nur exakt vorkommende, als ganzes Wort).
 * Längere Werte zuerst, damit z. B. „Muster GmbH“ (Kunde) vor „Muster“ (Firma) greift.
 * Werte mit weniger als 2 Zeichen werden nicht ersetzt (zu viele Zufallstreffer).
 */
export function zuPlatzhaltern(eingabe, werte = {}) {
  const s = String(eingabe ?? '');
  const paare = [];
  const gesehen = new Set();
  for (const k of PLATZHALTER) {
    const w = text(werte[k]);
    if ([...w].length < 2 || gesehen.has(w)) continue;
    gesehen.add(w);
    paare.push([w, k]);
  }
  if (!paare.length) return s;
  paare.sort((a, b) => b[0].length - a[0].length);
  const nach = new Map(paare);
  // Kein Buchstabe und keine Ziffer direkt davor oder danach (sonst würde „12“ in „2012“ ersetzt)
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${paare.map(([w]) => escape(w)).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  return s.replace(re, (treffer) => `{${nach.get(treffer)}}`);
}

/** Welche Platzhalter kommen im Text vor? (für Hinweise in der Oberfläche) */
export function platzhalterIn(vorlage) {
  const s = String(vorlage ?? '');
  return PLATZHALTER.filter((k) => s.includes(`{${k}}`));
}

/** Name prüfen: getrimmt, Leerraum zusammengefasst. Liefert { name } oder { fehler }. */
export function nameAus(eingabe, vorhandene = []) {
  const name = String(eingabe ?? '').trim().replace(/\s+/g, ' ');
  if (!name) return { fehler: 'Gib einen Namen ein.' };
  if ([...name].length > MAX_NAME) return { fehler: `Höchstens ${MAX_NAME} Zeichen.` };
  const klein = name.toLocaleLowerCase('de');
  if (vorhandene.some((v) => String(v?.name ?? '').toLocaleLowerCase('de') === klein)) {
    return { fehler: 'Den Namen gibt es schon.' };
  }
  return { name };
}

/** Vorlage aus den aktuellen Feldern: Betreff und Text mit Platzhaltern, gekürzt auf die Grenzen. */
export function vorlageAusFeldern({ betreff, nachricht }, werte = {}) {
  return {
    betreff: [...zuPlatzhaltern(String(betreff ?? '').trim(), werte)].slice(0, MAX_BETREFF).join(''),
    nachricht: [...zuPlatzhaltern(String(nachricht ?? '').replace(/\r\n?/g, '\n').trim(), werte)].slice(0, MAX_TEXT).join(''),
  };
}

/** Hat der Nutzer die Nachricht seit dem letzten Einsetzen geändert? (Leerraum am Rand zählt nicht) */
export function nachrichtGeaendert(aktuell, ausgang) {
  const n = (s) => String(s ?? '').replace(/\r\n?/g, '\n').trim();
  return n(aktuell) !== n(ausgang);
}

/** Vorlagen nach Namen sortiert (deutsche Sortierung). */
export function sortiert(vorlagen) {
  return [...(Array.isArray(vorlagen) ? vorlagen : [])]
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'de', { sensitivity: 'base' }));
}

/** Kurze Vorschau einer Vorlage für die Liste (erste Zeile des Betreffs oder Textes, eingesetzt). */
export function vorschau(vorlage, werte = {}, laenge = 60) {
  const quelle = text(vorlage?.betreff) || text(vorlage?.nachricht).split('\n')[0] || '';
  const s = einsetzen(quelle, werte);
  const z = [...s];
  return z.length > laenge ? `${z.slice(0, laenge - 1).join('')}…` : s;
}
