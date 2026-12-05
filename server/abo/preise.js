// Preise der Abos (Surhay, 04.12.2026): alle inkl. 19 % USt., für Verbraucher und Unternehmer gleich.
// Gründerpreis gilt dauerhaft für die ersten GRUENDER_MAX Abos. Beträge in Cent (brutto).
// In Stripe heißen die Preise nach ihrem lookup_key (scripts/stripe-einrichten.mjs legt sie an).

export const UST_SATZ_PROZENT = 19;
export const TESTPHASE_TAGE = 30;
export const TESTPHASE_PLAN = 'plus';
/** Tage vor Ende der Testphase, an denen der Hinweis (Mail und Banner) kommt: Tag 23 von 30. */
export const TESTPHASE_HINWEIS_TAGE = 7;
export const GRUENDER_MAX_STANDARD = 100;

export const PREISE = Object.freeze({
  plus: Object.freeze({
    monat: Object.freeze({ normal: 899, gruender: 399 }),
    jahr: Object.freeze({ normal: 7199, gruender: 3599 }),
  }),
  pro: Object.freeze({
    monat: Object.freeze({ normal: 1799, gruender: 499 }),
    jahr: Object.freeze({ normal: 14399, gruender: 4799 }),
  }),
});

export const PLAENE = Object.freeze(['plus', 'pro']);
export const INTERVALLE = Object.freeze(['monat', 'jahr']);

/** lookup_key des Stripe-Preises, z. B. saldwell_plus_jahr_gruender. */
export function lookupKey(plan, intervall, gruender = false) {
  if (!PLAENE.includes(plan) || !INTERVALLE.includes(intervall)) throw new Error(`Unbekannter Preis: ${plan}/${intervall}`);
  return `saldwell_${plan}_${intervall}${gruender ? '_gruender' : ''}`;
}

/** Umgekehrt: { plan, intervall, gruender } aus dem lookup_key oder null. */
export function ausLookupKey(key) {
  const m = /^saldwell_(plus|pro)_(monat|jahr)(_gruender)?$/.exec(key ?? '');
  return m ? { plan: m[1], intervall: m[2], gruender: Boolean(m[3]) } : null;
}

/** Bruttopreis in Cent. */
export function preisCent(plan, intervall, gruender = false) {
  return PREISE[plan][intervall][gruender ? 'gruender' : 'normal'];
}

/** Netto und Steuer aus einem Bruttobetrag (ganze Cent, kaufmännisch gerundet). */
export function nettoAusBrutto(bruttoCents, satz = UST_SATZ_PROZENT) {
  const b = BigInt(bruttoCents);
  const s = BigInt(satz);
  const netto = (b * 100n * 2n + (100n + s)) / ((100n + s) * 2n); // round half up
  return { nettoCents: Number(netto), steuerCents: Number(b - netto) };
}
