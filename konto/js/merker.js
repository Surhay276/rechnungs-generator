// Merker von der Website für den Weg ins Konto (Vertrag mit dem Website-Thread, BPMN W09/S01):
//   ?plan=plus|pro  auf registrieren.html: nach der Einrichtung bzw. beim ersten Laden der Übersicht einmal
//                   zu /konto/abo.html (nur der Sprung, die Abo-Logik bleibt unberührt)
//   ?von=umzug      die Übersicht bzw. Einrichtung bietet „Daten mitbringen“ an (liest 'saldwell:von')
// Gemerkt im sessionStorage. Damit die Merker den Bestätigungslink überstehen (der öffnet meist einen neuen Tab),
// schickt registrieren.js sie mit, der Server hängt sie an den Link an (&plan=…&von=…), bestaetigen.js merkt sie neu.
// Ohne DOM: Speicher und Parameter kommen als Argumente. Tests: server/test/merker.test.js

export const PLAN_SCHLUESSEL = 'saldwell:plan';
export const VON_SCHLUESSEL = 'saldwell:von';
export const ABO_SEITE = '/konto/abo.html';
const PLAENE = ['plus', 'pro'];
const HERKUENFTE = ['umzug'];

const standardSpeicher = () => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };

/** Gültigen Plan aus einem Wert ('plus' | 'pro'), sonst null. */
export const planAus = (wert) => (PLAENE.includes(wert) ? wert : null);
/** Gültige Herkunft ('umzug'), sonst null. */
export const vonAus = (wert) => (HERKUENFTE.includes(wert) ? wert : null);

/**
 * Merker aus URL-Parametern übernehmen (unbekannte Werte werden ignoriert, vorhandene Merker bleiben dann).
 * @param {URLSearchParams} params
 * @returns {{ plan: string|null, von: string|null }} was gemerkt wurde
 */
export function merkeAus(params, speicher = standardSpeicher()) {
  const plan = planAus(params?.get?.('plan'));
  const von = vonAus(params?.get?.('von'));
  try {
    if (plan) speicher?.setItem(PLAN_SCHLUESSEL, plan);
    if (von) speicher?.setItem(VON_SCHLUESSEL, von);
  } catch { /* privater Modus: dann eben ohne Merker */ }
  return { plan, von };
}

/** Gemerkte Werte lesen (für den Bestätigungslink). */
export function gemerkt(speicher = standardSpeicher()) {
  try {
    return { plan: planAus(speicher?.getItem(PLAN_SCHLUESSEL)), von: vonAus(speicher?.getItem(VON_SCHLUESSEL)) };
  } catch {
    return { plan: null, von: null };
  }
}

/**
 * Einmaliger Sprung zur Abo-Seite nach gewähltem Tarif. Der Merker wird dabei immer gelöscht.
 * Nur für bestätigte Inhaber (das Abo gehört dem Inhaber), sonst null.
 * @param {{ user?: { emailVerified?: boolean }, company?: { role?: string } }} konto
 * @returns {string|null} Ziel oder null
 */
export function planSprung(konto, speicher = standardSpeicher()) {
  let plan = null;
  try {
    plan = planAus(speicher?.getItem(PLAN_SCHLUESSEL));
  } catch { return null; }
  if (!plan) return null;
  // Unbestätigt bleibt der Merker für später (die Übersicht zeigt dann nur den Bestätigungshinweis)
  if (!konto?.user?.emailVerified) return null;
  try { speicher.removeItem(PLAN_SCHLUESSEL); } catch { /* egal */ }
  return konto?.company?.role === 'owner' ? ABO_SEITE : null;
}
