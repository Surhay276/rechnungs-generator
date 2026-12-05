// Tarife mit ihrer Monatsgrenze (abgeschlossene Rechnungen in der Cloud), eine Quelle für alle Konto-Module:
// Übersicht (dashboard-logik.js), Einrichtung (einrichtung-logik.js) und Cloud-Brücke (cloud-bruecke.js).
// Muss zu GRENZEN in server/daten/grenze.js passen (prüft server/test/konto-oberflaeche.test.js).
export const TARIFE = Object.freeze({
  free: Object.freeze({ name: 'Free', grenze: 3 }),
  plus: Object.freeze({ name: 'Plus', grenze: 200 }),
  pro: Object.freeze({ name: 'Pro', grenze: 800 }),
});
/** Nächster Tarif für den Upgrade-Hinweis (Pro hat keinen). */
export const NAECHSTER = Object.freeze({ free: 'plus', plus: 'pro' });
