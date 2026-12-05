// Ansicht der Konto-Übersicht: welche Bereiche zu sehen sind. Reine Logik ohne DOM, läuft im Browser
// (ansicht.js) und in Node (server/test/ansicht-unit.test.js).
//
// Maßgeblich ist der Stand im Konto (GET/PUT /api/konto/ansicht, server/einrichtung/ansicht.js). Eine Kopie
// liegt im localStorage (MERKER), damit ansicht-platz.js ausgeblendete Bereiche schon vor dem ersten
// Zeichnen weglässt (keine Layout-Sprünge).

/** Gleiche Reihenfolge wie server/einrichtung/ansicht.js (ANSICHT_BEREICHE). */
export const BEREICHE = Object.freeze([
  { key: 'kacheln', titel: 'Kennzahlen', ikon: 'chart-column' },
  { key: 'schritte', titel: 'Als Nächstes', ikon: 'list-todo' },
  { key: 'einrichtung', titel: 'Einrichtung', ikon: 'circle-check' },
  { key: 'rechnungen', titel: 'Letzte Rechnungen', ikon: 'file-text' },
]);
export const SCHLUESSEL = Object.freeze(BEREICHE.map((b) => b.key));
export const MERKER = 'saldwell:ansicht:aus';
/** Bereiche, die ansicht-platz.js über <html data-d-aus> sofort per CSS ausblendet (dashboard.css). */
export const PER_CSS = Object.freeze(['kacheln', 'schritte', 'rechnungen']);

/** Nur bekannte Schlüssel, ohne Doppelte, in fester Reihenfolge. */
export function normalisiere(aus) {
  const menge = new Set(Array.isArray(aus) ? aus : []);
  return SCHLUESSEL.filter((k) => menge.has(k));
}

/** Liste aus dem Merker (Leerzeichen getrennt); kaputt oder leer: nichts ausgeblendet. */
export function ausMerker(wert) {
  return normalisiere(String(wert ?? '').split(/\s+/));
}

/** Wert für den Merker und für <html data-d-aus>. */
export function merkerWert(aus) {
  return normalisiere(aus).join(' ');
}

/** Einen Bereich an- oder ausschalten. */
export function schalte(aus, key, an) {
  const menge = new Set(normalisiere(aus));
  if (an) menge.delete(key); else menge.add(key);
  return normalisiere([...menge]);
}

/**
 * Welche Schalter die Person sieht. Die Einrichtung nur, solange es sie für sie gibt (Inhaber, nicht fertig).
 * Den Tarif-Hinweis gibt es nicht als Schalter: er bleibt immer sichtbar (Surhay 05.12.).
 * Cloud-Backup steht nur noch in der Seitenleiste, daher auch dafür kein Schalter mehr.
 * @param {{ einrichtung?: boolean }} p
 */
export function angeboteneBereiche({ einrichtung = false } = {}) {
  return BEREICHE.filter((b) => b.key !== 'einrichtung' || einrichtung);
}
