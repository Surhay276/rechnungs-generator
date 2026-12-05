// Reine Logik für das zentrale Speichern der Seite Einstellungen (konto/einstellungen.html), ohne DOM.
// Die Reiter Firma, Rechnung, Erinnerungen und Konto sammeln ihre Änderungen gemeinsam; gespeichert
// wird mit einer Leiste für die ganze Seite. Wer mit ungespeicherten Änderungen geht, wird gefragt.
// Texte: Deutsch, Du-Form, keine Gedankenstriche.

export const TEXTE = Object.freeze({
  pruefen: 'Bitte prüf die markierten Felder.',
  speichert: 'Speichert …',
  fehler: 'Speichern hat nicht geklappt. Versuch es bitte gleich noch einmal.',
  gespeichert: 'Gespeichert',
});

/**
 * Geänderte Reiter aller Teile, ohne Doppelte und in der Reihenfolge der Reiter.
 * @param {Array<{ geaendert: () => string[] }>} teile
 * @param {readonly string[]} reihenfolge Reiter der Seite (BEREICHE)
 */
export function geaenderteBereiche(teile, reihenfolge) {
  const alle = new Set();
  for (const t of teile) for (const b of t.geaendert() ?? []) alle.add(b);
  return reihenfolge.filter((b) => alle.has(b));
}

/**
 * Verlässt ein Klick auf diesen Link die Seite? Nur dann fragen wir nach.
 * Nicht gefragt wird bei neuem Tab (target, Strg/Cmd/Umschalt, Mittelklick), Download,
 * Anker auf derselben Seite und Adressen wie mailto: oder tel:.
 * @param {{ href: string, aktuell: string, target?: string, download?: boolean,
 *   button?: number, strg?: boolean, meta?: boolean, umschalt?: boolean, alt?: boolean }} klick
 */
export function verlaesstSeite({ href, aktuell, target = '', download = false, button = 0, strg = false, meta = false, umschalt = false, alt = false }) {
  if (!href || download) return false;
  if (button !== 0 || strg || meta || umschalt || alt) return false;
  if (target && target !== '_self') return false;
  let ziel;
  let hier;
  try {
    hier = new URL(aktuell);
    ziel = new URL(href, hier);
  } catch {
    return false;
  }
  if (ziel.protocol !== 'http:' && ziel.protocol !== 'https:') return false;
  // Nur der Anker ändert sich: gleiche Seite, die Eingaben bleiben
  if (ziel.origin === hier.origin && ziel.pathname === hier.pathname && ziel.search === hier.search && ziel.hash) return false;
  return true;
}
