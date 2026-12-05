// Ansicht der Konto-Übersicht (Dashboard): welche Bereiche die Person ausgeblendet hat. Reine Logik ohne Datenbank.
//
// Gespeichert je Person in users.onboarding (siehe 007_einrichtung.sql) unter ansicht: { aus: [...] }.
// Die Einrichtung ist ein Sonderfall: ihr Schalter ist das bestehende Feld ausgeblendet (das X auf der Karte),
// damit beide Wege denselben Stand haben. Die Seite hält dieselbe Liste in konto/js/ansicht-logik.js
// (Test server/test/ansicht-unit.test.js prüft, dass beide gleich sind).

// Der Tarif-Hinweis ist immer sichtbar (Surhay 05.12.): kein Bereich mehr, alte gespeicherte Werte fallen weg.
// Cloud-Backup steht nur noch in der Seitenleiste: ebenso kein Bereich mehr, alte Werte 'backup' fallen weg.
export const ANSICHT_BEREICHE = Object.freeze(['kacheln', 'schritte', 'einrichtung', 'rechnungen']);

const istObjekt = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** Ausgeblendete Bereiche aus dem gespeicherten Stand, in fester Reihenfolge, Unbekanntes fällt weg. */
export function leseAus(gespeichert) {
  const z = istObjekt(gespeichert) ? gespeichert : {};
  const liste = istObjekt(z.ansicht) && Array.isArray(z.ansicht.aus) ? z.ansicht.aus : [];
  const aus = new Set(liste);
  if (z.ausgeblendet === true) aus.add('einrichtung');
  else aus.delete('einrichtung');
  return ANSICHT_BEREICHE.filter((k) => aus.has(k));
}

/**
 * Neuer gespeicherter Stand mit diesen ausgeblendeten Bereichen. Alles andere (erledigt, gestartet,
 * uebernahme) bleibt, wie es ist.
 */
export function setzeAus(gespeichert, aus = [], jetzt = new Date()) {
  const alt = istObjekt(gespeichert) ? gespeichert : {};
  const menge = new Set(Array.isArray(aus) ? aus : []);
  return {
    ...alt,
    ausgeblendet: menge.has('einrichtung'),
    ansicht: { aus: ANSICHT_BEREICHE.filter((k) => k !== 'einrichtung' && menge.has(k)) },
    aktualisiert: jetzt.toISOString(),
  };
}
