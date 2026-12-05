/**
 * Steuernummer beim Tippen gliedern: Schrägstriche setzt das Programm, nicht der Mensch.
 *
 * Die Steuernummer im Länderformat (Bescheid vom Finanzamt) hat je Bundesland 10 oder 11 Ziffern und eine
 * eigene Gliederung (Finanzamt / Bezirk / Unterscheidungsnummer mit Prüfziffer):
 *   2/3/5   12/345/67890     Berlin, Hamburg, Niedersachsen, Rheinland-Pfalz, Bremen, Schleswig-Holstein
 *   3/3/5   123/456/78901    Bayern, Brandenburg, Hessen, Mecklenburg-Vorpommern, Saarland, Sachsen,
 *                            Sachsen-Anhalt, Thüringen
 *   3/4/4   123/4567/8901    Nordrhein-Westfalen
 *   5/5     12345/67890      Baden-Württemberg
 * Bremen, Hessen und Schleswig-Holstein schreiben im Bescheid Leerzeichen statt Schrägstrichen; beides ist
 * dieselbe Nummer (isValidTaxNumber in checks.js zählt nur die Ziffern). Wir setzen einheitlich Schrägstriche.
 * Die 13-stellige Form (ELSTER, bundeseinheitlich) bleibt ohne Gliederung.
 *
 * Das Bundesland leiten wir grob aus der PLZ ab (Leitregionen). An Landesgrenzen kann das danebenliegen;
 * deshalb entscheidet am Ende die Zahl der Ziffern: 10 Ziffern ohne passendes Muster → 2/3/5, 11 → 3/3/5.
 * Eine USt-IdNr. (beginnt mit zwei Buchstaben) bleibt unberührt.
 */

/** Gliederungen (Längen der Teile). */
export const MUSTER = Object.freeze({
  zweiDreiFuenf: Object.freeze([2, 3, 5]),
  dreiDreiFuenf: Object.freeze([3, 3, 5]),
  nrw: Object.freeze([3, 4, 4]),
  bw: Object.freeze([5, 5]),
});

const summe = (teile) => teile.reduce((a, b) => a + b, 0);

/**
 * Gliederung nach der PLZ (Leitregion = erste zwei Ziffern). Unbekannt: null.
 * @param {string} plz
 * @returns {readonly number[]|null}
 */
export function musterAusPlz(plz) {
  const p = String(plz ?? '').trim();
  if (!/^\d{5}$/.test(p)) return null;
  const r = Number(p.slice(0, 2));
  // Baden-Württemberg
  if ((r >= 68 && r <= 69) || (r >= 70 && r <= 79) || r === 88) return MUSTER.bw;
  // Nordrhein-Westfalen
  if (r === 32 || r === 33 || (r >= 40 && r <= 48) || (r >= 50 && r <= 53) || (r >= 57 && r <= 59)) return MUSTER.nrw;
  // Berlin, Hamburg, Schleswig-Holstein, Bremen, Niedersachsen, Rheinland-Pfalz
  if ((r >= 10 && r <= 13) || (r >= 20 && r <= 31) || r === 37 || r === 38 || r === 49 || (r >= 54 && r <= 56) || r === 67) {
    return MUSTER.zweiDreiFuenf;
  }
  // Sachsen, Thüringen, Sachsen-Anhalt, Brandenburg, Mecklenburg-Vorpommern, Hessen, Saarland, Bayern
  return MUSTER.dreiDreiFuenf;
}

/** Sieht die Eingabe nach einer USt-IdNr. aus (zwei Buchstaben vorn)? Dann nicht gliedern. */
export const istUstIdEingabe = (eingabe) => /^\s*[A-Za-z]{2}/.test(String(eingabe ?? ''));

/** Gliederung für so viele Ziffern: das Muster der PLZ, solange es passt, sonst nach der Länge. */
function waehleMuster(anzahl, ausPlz) {
  if (anzahl > 11) return null; // 13-stellige ELSTER-Form: keine Gliederung
  const grund = ausPlz ?? MUSTER.zweiDreiFuenf;
  if (anzahl <= summe(grund)) return grund;
  // Mehr Ziffern als das Muster der PLZ fasst: 11 Ziffern
  return grund === MUSTER.nrw ? MUSTER.nrw : MUSTER.dreiDreiFuenf;
}

/**
 * Ziffern in Teile mit Schrägstrich gliedern. Ein Schrägstrich kommt erst, wenn die nächste Ziffer da ist,
 * damit Löschen mit der Rücktaste nicht hängen bleibt.
 * @param {string} eingabe was im Feld steht
 * @param {string} [plz] PLZ der Firma (wählt die Gliederung des Bundeslands)
 * @returns {string}
 */
export function gliedereSteuernummer(eingabe, plz = '') {
  const roh = String(eingabe ?? '');
  if (istUstIdEingabe(roh)) return roh;
  const ziffern = roh.replace(/\D/g, '').slice(0, 13);
  const muster = waehleMuster(ziffern.length, musterAusPlz(plz));
  if (!muster) return ziffern;
  const teile = [];
  let pos = 0;
  for (const laenge of muster) {
    if (pos >= ziffern.length) break;
    teile.push(ziffern.slice(pos, pos + laenge));
    pos += laenge;
  }
  return teile.join('/');
}

/** Beispiel für den Platzhalter nach Bundesland (aus der PLZ). */
export function beispielSteuernummer(plz = '') {
  const muster = musterAusPlz(plz) ?? MUSTER.zweiDreiFuenf;
  return gliedereSteuernummer('1234567890123'.slice(0, summe(muster)), plz);
}

/**
 * Wo steht die Schreibmarke nach dem Gliedern? Gleich viele Ziffern davor wie vorher.
 * @param {string} neu gegliederter Text
 * @param {number} ziffernDavor Ziffern links der Marke vor dem Gliedern
 */
export function markeNachGliedern(neu, ziffernDavor) {
  if (ziffernDavor <= 0) return 0;
  let gezaehlt = 0;
  for (let i = 0; i < neu.length; i++) {
    if (/\d/.test(neu[i])) gezaehlt++;
    if (gezaehlt === ziffernDavor) return i + 1;
  }
  return neu.length;
}
