// Kommt die Person von der Umzugsseite (saldwell.com/app, alte Gratis-App)? Dann zeigen Einrichtung und
// Übersicht den Weg zu „Daten mitbringen“ (Einstellungen, konto/js/umzug.js) deutlicher.
// Die Anmelde- und Registrierungsseiten legen ?von=umzug als sessionStorage 'saldwell:von' = 'umzug' ab.
// Hier wird daraus ein Merker im localStorage, damit der Hinweis auch nach dem Schließen des Tabs noch da ist,
// bis eine Sicherung übernommen wurde. Ohne DOM (Tests: server/test/umzug-herkunft.test.js).

export const VON_KEY = 'saldwell:von';
export const MERKER_KEY = 'saldwell:von-umzug';
/** Karte „Daten mitbringen“ in den Einstellungen, gleich aufgeklappt. */
export const UMZUG_ZIEL = '/konto/einstellungen.html#umzug-karte';

const sicher = (f, ersatz = null) => { try { return f(); } catch { return ersatz; } };

/**
 * true, wenn die Person über die Umzugsseite kam (diese Sitzung oder gemerkt).
 * @param {Storage|null} [sitzung] sessionStorage
 * @param {Storage|null} [speicher] localStorage
 */
export function kommtAusUmzug(sitzung = globalThis.sessionStorage, speicher = globalThis.localStorage) {
  if (sicher(() => sitzung?.getItem(VON_KEY)) === 'umzug') {
    sicher(() => speicher?.setItem(MERKER_KEY, '1'));
    return true;
  }
  return sicher(() => speicher?.getItem(MERKER_KEY)) === '1';
}

/** Nach einer übernommenen Sicherung: Hinweis nicht mehr zeigen. */
export function umzugErledigt(sitzung = globalThis.sessionStorage, speicher = globalThis.localStorage) {
  sicher(() => speicher?.removeItem(MERKER_KEY));
  sicher(() => { if (sitzung?.getItem(VON_KEY) === 'umzug') sitzung.removeItem(VON_KEY); });
}
