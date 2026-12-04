// Welche Plus-Funktion darf welcher Tarif (Phase F)? Laut Preistabelle:
//   Versand per E-Mail und Zahlstatus: Free begrenzt, Plus und Pro unbegrenzt.
//   Zahlungserinnerungen, Angebote, wiederkehrende Rechnungen: nur Plus und Pro.
// Solange es noch kein Abo gibt (Stripe kommt in Phase H), sind alle Funktionen für alle
// Konten offen, wie beim Archiv. Mit TARIFE_DURCHSETZEN=1 gilt die Tabelle unten.
import { anfragefehler } from '../lib/fehler.js';

export const UPGRADE_URL = 'https://saldwell.de/preise';

/** Funktionen und ab welchem Tarif sie gelten. */
export const FUNKTIONEN = Object.freeze({
  versand: 'free',      // Free: höchstens FREE_VERSAND_MONAT E-Mails mit Rechnung im Monat
  zahlstatus: 'free',
  erinnerungen: 'plus',
  angebote: 'plus',
  serien: 'plus',
});

/** Free: Rechnungen per E-Mail im Monat (so viele, wie Free in der Cloud abschließen darf). */
export const FREE_VERSAND_MONAT = 3;

const RANG = Object.freeze({ free: 0, plus: 1, pro: 2 });
const NAME = Object.freeze({ free: 'Free', plus: 'Plus', pro: 'Pro' });

/** true, wenn die Tarife geprüft werden (erst mit dem Abo in Phase H). */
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
    { plan: plan ?? 'free', noetig, funktion, upgradeUrl: UPGRADE_URL });
}

/** Für die Oberfläche: welche Funktionen hat dieses Konto? */
export function funktionenFuer(plan, env = process.env) {
  return Object.fromEntries(Object.keys(FUNKTIONEN).map((f) => [f, erlaubt(plan, f, env)]));
}
