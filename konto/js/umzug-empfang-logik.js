// Daten direkt aus der alten Saldwell-App holen (ohne Datei): reine Logik ohne DOM.
// „Aus der alten App holen“ (Einstellungen > Daten mitbringen, umzug.js) öffnet die Umzugsseite
// saldwell.com/app/?an=konto als Fenster. Die Seite liest dort den Speicher der alten App und übergibt die
// Sicherung per postMessage (umzug/js/umzug.js). Danach läuft dieselbe Vorschau wie mit einer Datei.
// Angenommen wird nur, was vom Origin der alten App kommt und genau aus dem geöffneten Fenster.
// Nachrichtentypen wie NACHRICHT in umzug/js/umzug-logik.js (tests/umzug.test.js gleicht beide ab).

/** Adresse der Umzugsseite (dort lag die alte Gratis-App, ihr localStorage gehört zu diesem Origin). */
export const UMZUG_URL = 'https://saldwell.com/app/?an=konto';
export const UMZUG_ORIGIN = 'https://saldwell.com';
export const FENSTER_NAME = 'saldwell-umzug';

export const NACHRICHT = Object.freeze({
  bereit: 'saldwell-umzug-bereit',
  leer: 'saldwell-umzug-leer',
  anfrage: 'saldwell-umzug-anfrage',
  sicherung: 'saldwell-umzug-sicherung',
  erhalten: 'saldwell-umzug-erhalten',
});

const istObjekt = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Prüft eine eingehende Nachricht. Liefert { typ, sicherung? } oder null, wenn sie nicht von der
 * Umzugsseite im geöffneten Fenster stammt oder kein bekannter Typ ist.
 * @param {{ origin: string, source: unknown, data: unknown }} ereignis MessageEvent
 * @param {unknown} fenster Rückgabe von window.open
 * @param {string} [origin]
 */
export function pruefeNachricht(ereignis, fenster, origin = UMZUG_ORIGIN) {
  if (!ereignis || !fenster || ereignis.source !== fenster || ereignis.origin !== origin) return null;
  const d = ereignis.data;
  if (!istObjekt(d)) return null;
  if (d.typ === NACHRICHT.bereit || d.typ === NACHRICHT.leer) return { typ: d.typ };
  if (d.typ === NACHRICHT.sicherung && istObjekt(d.sicherung) && d.sicherung.app === 'rechnungs-generator') {
    return { typ: d.typ, sicherung: d.sicherung };
  }
  return null;
}
