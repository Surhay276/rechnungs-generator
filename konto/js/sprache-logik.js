// Reine Logik der Sprachwahl (ohne DOM, läuft auch in Node für die Tests): Sprachen, Normalisierung,
// Muster aus den Wörterbüchern bauen und einen Text nachschlagen. Die DOM-Seite steckt in sprache.js.
//
// Wörterbuch-Module (sprache-en.js, sprache-tr.js) exportieren:
//   WOERTER  { 'Deutscher Text': 'Übersetzung' }   Schlüssel normalisiert (Leerraum zusammengefasst, getrimmt)
//   MUSTER   [['Aktionen für {}', 'Actions for {1}'], [/^…$/, 'ersatz' | (m, …gruppen) => text]]
//            In Zeichenketten-Mustern steht {} für ein beliebiges Stück Text. In der Übersetzung holen {1}, {2} …
//            die Stücke in beliebiger Reihenfolge zurück; jedes Stück wird selbst noch einmal nachgeschlagen
//            (z. B. ein Monatsname in „Bezahlt im {}“). RegExp-Einträge bekommen die Gruppen ebenso schon
//            übersetzt, als $1 … im Ersatztext oder als Argumente der Funktion.

export const SPRACHEN = ['de', 'en', 'tr'];
export const SPEICHER_SCHLUESSEL = 'saldwell:sprache';
export const STANDARD = 'de';

export const istSprache = (v) => SPRACHEN.includes(v);

/** Leerraum zusammenfassen und trimmen (auch geschützte Leerzeichen). */
export function normalisiere(s) {
  return String(s ?? '').replace(/[\s  ]+/g, ' ').trim();
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Wandelt die MUSTER-Liste in { re, ziel, gewicht } um, spezifischere (mehr fester Text) zuerst. */
export function baueMuster(liste = []) {
  const raus = [];
  for (const [quelle, ziel] of liste) {
    if (quelle instanceof RegExp) { raus.push({ re: quelle, ziel, gewicht: Infinity }); continue; }
    const teile = normalisiere(quelle).split('{}');
    const re = new RegExp(`^${teile.map(esc).join('(.+?)')}$`);
    raus.push({ re, ziel, gewicht: teile.join('').length });
  }
  // Stabile Sortierung: RegExp-Einträge in ihrer Reihenfolge vorn, dann nach Länge des festen Texts
  return raus.sort((a, b) => b.gewicht - a.gewicht);
}

const gebaut = new WeakMap();
function muster(woerterbuch) {
  let m = gebaut.get(woerterbuch);
  if (!m) { m = baueMuster(woerterbuch.muster); gebaut.set(woerterbuch, m); }
  return m;
}

/**
 * Übersetzt einen Text. Liefert die Übersetzung oder null, wenn nichts passt (dann bleibt der Text, wie er ist).
 * @param {string} text
 * @param {{ woerter: Record<string,string>, muster?: Array }} woerterbuch
 */
export function uebersetze(text, woerterbuch, tiefe = 0) {
  const t = normalisiere(text);
  if (!t || !woerterbuch) return null;
  const w = woerterbuch.woerter;
  if (Object.hasOwn(w, t)) return w[t];
  if (tiefe > 2) return null;
  const stueck = (g) => (g == null ? '' : uebersetze(g, woerterbuch, tiefe + 1) ?? g);
  for (const { re, ziel } of muster(woerterbuch)) {
    const m = re.exec(t);
    if (!m) continue;
    const gruppen = m.slice(1).map(stueck);
    if (typeof ziel === 'function') return ziel(m[0], ...gruppen);
    return ziel.replace(/\{(\d)\}|\$(\d)/g, (_, a, b) => gruppen[Number(a ?? b) - 1] ?? '');
  }
  return null;
}

/** Text mit dem Leerraum am Anfang und Ende des Originals übersetzen (für Textknoten). */
export function uebersetzeMitRand(roh, woerterbuch) {
  const aus = uebersetze(roh, woerterbuch);
  if (aus == null) return null;
  const vorn = /^\s*/.exec(roh)[0];
  const hinten = /\s*$/.exec(roh)[0];
  return vorn + aus + hinten;
}

/**
 * Ländernamen (Kundenliste, Auswahl „Land“ aus shared/tax.js mit Intl.DisplayNames auf Deutsch) als
 * Wörterbuch Deutsch → Zielsprache, ebenfalls über Intl.DisplayNames. Ohne Intl: leer.
 */
export function laenderWoerter(locale, DisplayNames = globalThis.Intl?.DisplayNames) {
  if (typeof DisplayNames !== 'function') return {};
  let de;
  let ziel;
  try {
    de = new DisplayNames(['de'], { type: 'region' });
    ziel = new DisplayNames([locale], { type: 'region' });
  } catch { return {}; }
  const raus = {};
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const a of ABC) {
    for (const b of ABC) {
      const code = a + b;
      let d;
      let z;
      try { d = de.of(code); z = ziel.of(code); } catch { continue; }
      if (d && z && d !== code && d !== z) raus[normalisiere(d)] = z;
    }
  }
  return raus;
}

/** Gewählte Sprache aus dem Speicherwert, sonst Standard. */
export function spracheAus(wert) {
  return istSprache(wert) ? wert : STANDARD;
}
