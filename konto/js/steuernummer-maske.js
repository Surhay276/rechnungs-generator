// Steuernummer beim Tippen gliedern: Schrägstriche setzt das Programm, man tippt nur Ziffern.
// Das Format hängt vom Bundesland ab (Format des Finanzamts auf dem Steuerbescheid). Das Land ergibt
// sich aus der PLZ der Firma. Ohne PLZ: 10 Ziffern 2/3/5, 11 Ziffern 3/3/5. 13 Ziffern (bundeseinheitlich,
// ELSTER) bleiben ohne Trennzeichen. Eine USt-IdNr. (beginnt mit Buchstaben) wird nicht angefasst.
// Reine Funktionen oben (testbar), bindeSteuernummerMaske() hängt sich an ein Eingabefeld.

/** Gruppen je Bundesland (Ziffern je Block). */
const FORMATE = Object.freeze({
  BW: [5, 5], BY: [3, 3, 5], BE: [2, 3, 5], BB: [3, 3, 5], HB: [2, 3, 5], HH: [2, 3, 5], HE: [3, 3, 5],
  MV: [3, 3, 5], NI: [2, 3, 5], NW: [3, 4, 4], RP: [2, 3, 4, 1], SL: [3, 3, 5], SN: [3, 3, 5], ST: [3, 3, 5],
  SH: [2, 3, 5], TH: [3, 3, 5],
});

// Erste zwei Ziffern der PLZ → Bundesland (Leitregionen; an Grenzen nicht immer genau,
// daher gilt bei abweichender Ziffernzahl die Regel nach Anzahl, siehe gliederung()).
const PLZ_LAND = [
  [1, 2, 'SN'], [3, 3, 'BB'], [4, 4, 'SN'], [6, 6, 'ST'], [7, 7, 'TH'], [8, 9, 'SN'], [10, 14, 'BE'], [15, 16, 'BB'],
  [17, 19, 'MV'], [20, 22, 'HH'], [23, 25, 'SH'], [26, 27, 'NI'], [28, 28, 'HB'], [29, 31, 'NI'], [32, 33, 'NW'],
  [34, 36, 'HE'], [37, 38, 'NI'], [39, 39, 'ST'], [40, 48, 'NW'], [49, 49, 'NI'], [50, 53, 'NW'], [54, 56, 'RP'],
  [57, 59, 'NW'], [60, 65, 'HE'], [66, 66, 'SL'], [67, 67, 'RP'], [68, 79, 'BW'], [80, 87, 'BY'], [88, 88, 'BW'],
  [89, 97, 'BY'], [98, 99, 'TH'],
];

/** Bundesland-Kürzel aus einer deutschen PLZ (fünf Ziffern), sonst null. */
export function landAusPlz(plz) {
  const p = String(plz ?? '').trim();
  if (!/^\d{5}$/.test(p)) return null;
  const n = Number(p.slice(0, 2));
  return PLZ_LAND.find(([von, bis]) => n >= von && n <= bis)?.[2] ?? null;
}

const summe = (g) => g.reduce((a, b) => a + b, 0);

/** Gruppen für n Ziffern (n wächst beim Tippen). null = ohne Trennzeichen. */
export function gliederung(n, land = null) {
  const eigen = land ? FORMATE[land] : null;
  if (eigen && n <= summe(eigen)) return eigen;
  if (n <= 10) return land === 'BW' ? [5, 5] : land === 'RP' ? [2, 3, 4, 1] : [2, 3, 5];
  if (n === 11) return land === 'NW' ? [3, 4, 4] : [3, 3, 5];
  return null;
}

/** true, wenn die Eingabe nach Steuernummer aussieht (Ziffern, Leerzeichen, Schrägstriche). */
export const siehtAusWieSteuernummer = (wert) => /^[\d\s/]*$/.test(String(wert ?? '')) && /\d/.test(String(wert ?? ''));

/** Ziffern mit Schrägstrichen gliedern, z. B. ("2181508150", "BE") → "21/815/08150". */
export function formatiereSteuernummer(wert, land = null) {
  const ziffern = String(wert ?? '').replace(/\D/g, '').slice(0, 13);
  const gruppen = gliederung(ziffern.length, land);
  if (!gruppen) return ziffern;
  const teile = [];
  let i = 0;
  for (const g of gruppen) {
    if (i >= ziffern.length) break;
    teile.push(ziffern.slice(i, i + g));
    i += g;
  }
  return teile.join('/');
}

/** Position nach der k-ten Ziffer in einem formatierten Text. */
function positionNachZiffern(text, k) {
  if (k <= 0) return 0;
  let gezaehlt = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (/\d/.test(text[i])) gezaehlt += 1;
    if (gezaehlt === k) return i + 1;
  }
  return text.length;
}

/**
 * Hängt die Maske an ein Eingabefeld. plz(): liefert die aktuelle PLZ (für das Format des Landes).
 * Löst nach dem Umformatieren kein weiteres Ereignis aus; das ursprüngliche 'input' läuft normal weiter.
 */
export function bindeSteuernummerMaske(input, { plz = () => '' } = {}) {
  if (!input) return;
  input.setAttribute('inputmode', 'text'); // USt-IdNr. braucht Buchstaben: keine reine Zifferntastatur
  let vorher = input.value;
  input.addEventListener('input', (ev) => {
    const roh = input.value;
    if (!siehtAusWieSteuernummer(roh)) { vorher = roh; return; }
    const pos = input.selectionStart ?? roh.length;
    let ziffernVor = roh.slice(0, pos).replace(/\D/g, '').length;
    let ziffern = roh.replace(/\D/g, '');
    // Rücktaste direkt hinter einem Schrägstrich: die Ziffer davor löschen (sonst käme der Strich sofort wieder)
    if (ev.inputType === 'deleteContentBackward' && ziffern === vorher.replace(/\D/g, '') && ziffernVor > 0) {
      ziffern = ziffern.slice(0, ziffernVor - 1) + ziffern.slice(ziffernVor);
      ziffernVor -= 1;
    }
    const neu = formatiereSteuernummer(ziffern, landAusPlz(plz()));
    if (neu !== roh) {
      input.value = neu;
      const p = positionNachZiffern(neu, ziffernVor);
      try { input.setSelectionRange(p, p); } catch { /* Feldtyp ohne Auswahl */ }
    }
    vorher = input.value;
  });
}
