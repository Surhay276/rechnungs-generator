// Ansicht der Konto-Übersicht: welche Bereiche zu sehen sind. Reine Logik ohne DOM, läuft im Browser
// (ansicht.js, upgrade-ui.js) und in Node (server/test/ansicht-unit.test.js).
//
// Maßgeblich ist der Stand im Konto (GET/PUT /api/konto/ansicht, server/einrichtung/ansicht.js). Eine Kopie
// liegt im localStorage (MERKER), damit ansicht-platz.js ausgeblendete Bereiche schon vor dem ersten
// Zeichnen weglässt (keine Layout-Sprünge) und der Tarif-Hinweis in der Navigation auf allen Seiten gilt.

/** Gleiche Reihenfolge wie server/einrichtung/ansicht.js (ANSICHT_BEREICHE). */
export const BEREICHE = Object.freeze([
  { key: 'kacheln', titel: 'Kennzahlen', ikon: 'banknote' },
  { key: 'schritte', titel: 'Als Nächstes', ikon: 'list' },
  { key: 'einrichtung', titel: 'Einrichtung', ikon: 'check-circle' },
  { key: 'backup', titel: 'Cloud-Backup', ikon: 'cloud' },
  { key: 'rechnungen', titel: 'Letzte Rechnungen', ikon: 'file-text' },
  { key: 'upgrade', titel: 'Tarif-Hinweis', ikon: 'sparkles' },
]);
export const SCHLUESSEL = Object.freeze(BEREICHE.map((b) => b.key));
export const MERKER = 'saldwell:ansicht:aus';
/** Bereiche, die ansicht-platz.js über <html data-d-aus> sofort per CSS ausblendet (dashboard.css). */
export const PER_CSS = Object.freeze(['kacheln', 'schritte', 'backup', 'rechnungen']);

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
 * Welche Schalter die Person sieht. Die Einrichtung nur, solange es sie für sie gibt (Inhaber, nicht fertig),
 * den Tarif-Hinweis nur, wenn es einen größeren Tarif gibt (Free, Plus; nie für die Steuerberatung).
 * @param {{ einrichtung?: boolean, plan?: string|null, rolle?: string|null }} p
 */
export function angeboteneBereiche({ einrichtung = false, plan = null, rolle = null } = {}) {
  const tarifHinweis = rolle !== 'accountant' && (plan === 'free' || plan === 'plus' || !plan);
  return BEREICHE.filter((b) => {
    if (b.key === 'einrichtung') return einrichtung;
    if (b.key === 'upgrade') return tarifHinweis;
    return true;
  });
}
