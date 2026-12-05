// Welche Plus- und Pro-Funktion darf welcher Tarif (Phase F und G)? Laut Preistabelle:
//   Versand per E-Mail und Zahlstatus: Free begrenzt, Plus und Pro unbegrenzt.
//   Zahlungserinnerungen, Angebote, wiederkehrende Rechnungen: nur Plus und Pro.
// Ohne TARIFE_DURCHSETZEN=1 sind alle Funktionen für alle Konten offen, wie beim Archiv.
// Mit dem Schalter gilt die Tabelle unten (und die Testphase startet, server/abo/plan.js).
import { anfragefehler } from '../lib/fehler.js';

/** Seite „Tarif und Abo“ im Konto (relativ; Mails setzen APP_ORIGIN davor). */
export const UPGRADE_URL = '/konto/abo.html';

/** Upgrade-Link mit vorgewähltem Tarif, z. B. /konto/abo.html?plan=pro. Ohne gültigen Tarif ohne Zusatz. */
export function upgradeUrlFuer(plan) {
  return plan === 'plus' || plan === 'pro' ? `${UPGRADE_URL}?plan=${plan}` : UPGRADE_URL;
}

/** Funktionen und ab welchem Tarif sie gelten. */
export const FUNKTIONEN = Object.freeze({
  versand: 'free',      // Free: höchstens FREE_VERSAND_MONAT E-Mails mit Rechnung im Monat
  zahlstatus: 'free',
  erinnerungen: 'plus',
  angebote: 'plus',
  serien: 'plus',
  // Pro (Phase G, server/pro/README.md)
  team: 'pro',          // weitere Nutzer einladen (bis PRO_MAX_NUTZER)
  firmen: 'pro',        // weitere Firmen anlegen (bis PRO_MAX_FIRMEN)
  steuerberater: 'pro', // Steuerberater-Zugang (nur lesen)
  datev: 'pro',         // DATEV-Export
  mahnungen: 'pro',     // Mahnstufen mit Verzugszinsen
});

/** Pro: Personen je Firma mit Rolle owner oder member (Steuerberater zählen nicht mit). */
export const PRO_MAX_NUTZER = 3;
/** Pro: Firmen, die eine Person als Inhaber haben darf. */
export const PRO_MAX_FIRMEN = 3;
/** Pro: Steuerberater-Zugänge je Firma. */
export const PRO_MAX_STEUERBERATER = 3;

/** Free: Rechnungen per E-Mail im Monat (so viele, wie Free in der Cloud abschließen darf). */
export const FREE_VERSAND_MONAT = 3;

const RANG = Object.freeze({ free: 0, plus: 1, pro: 2 });
const NAME = Object.freeze({ free: 'Free', plus: 'Plus', pro: 'Pro' });

/** true, wenn die Tarife geprüft werden und die Testphase startet (Phase H). */
export const tarifeAktiv = (env = process.env) => env.TARIFE_DURCHSETZEN === '1';

/** Darf der Tarif die Funktion nutzen? Unbekannter Tarif zählt als Free. */
export function erlaubt(plan, funktion, env = process.env) {
  if (!Object.hasOwn(FUNKTIONEN, funktion)) throw new Error(`Unbekannte Funktion: ${funktion}`);
  if (!tarifeAktiv(env)) return true;
  const rang = RANG[plan] ?? 0;
  return rang >= RANG[FUNKTIONEN[funktion]];
}

/** Wirft 402 'plan_required', wenn der Tarif die Funktion nicht hat. */
export function pruefeFunktion(plan, funktion, env = process.env) {
  if (erlaubt(plan, funktion, env)) return;
  const noetig = FUNKTIONEN[funktion];
  throw anfragefehler(402, 'plan_required', `Das geht mit Saldwell ${NAME[noetig]}.`,
    { plan: plan ?? 'free', noetig, funktion, upgradeUrl: upgradeUrlFuer(noetig) });
}

/** Für die Oberfläche: welche Funktionen hat dieses Konto? */
export function funktionenFuer(plan, env = process.env) {
  return Object.fromEntries(Object.keys(FUNKTIONEN).map((f) => [f, erlaubt(plan, f, env)]));
}
