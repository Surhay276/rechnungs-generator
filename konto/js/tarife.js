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

/** Seite „Tarif und Abo“ (wie UPGRADE_URL in server/plus/tarif.js). */
export const ABO_URL = '/konto/abo.html';
/** Link auf „Tarif und Abo“ mit vorgewähltem Tarif (plus, pro), sonst ohne Zusatz. */
export const aboUrl = (plan) => (plan === 'plus' || plan === 'pro' ? `${ABO_URL}?plan=${plan}` : ABO_URL);

/**
 * Upgrade-Link aus einer Server-Antwort (upgradeUrl), nur wenn sicher: die eigene Seite „Tarif und Abo“
 * (relativ, optional ?plan=plus|pro) oder eine https-Adresse. Sonst der Ersatz.
 */
export function sichereUpgradeUrl(wert, ersatz = ABO_URL) {
  const u = typeof wert === 'string' ? wert.trim() : '';
  if (/^\/konto\/abo\.html(\?plan=(plus|pro))?$/.test(u)) return u;
  return /^https:\/\/[^\s/]+\.[^\s]+$/.test(u) ? u : ersatz;
}
