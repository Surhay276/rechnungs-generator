// Stripe-Katalog: Produkte „Saldwell Plus“ und „Saldwell Pro“ mit allen 8 Preisen (EUR, inkl. USt.,
// lookup_keys aus preise.js). Idempotent: legt nur an, was fehlt oder nicht passt. Genutzt vom Server beim
// Start (sobald STRIPE_SECRET_KEY gesetzt ist, abschaltbar mit STRIPE_KATALOG_AUTO=0) und von
// scripts/stripe-einrichten.mjs.
//
// Gibt es einen Preis mit dem lookup_key schon mit anderem Betrag, wird ein neuer Preis angelegt und der
// lookup_key übertragen (transfer_lookup_key). Bestehende Abos behalten ihren alten Preis.
import { PREISE, PLAENE, INTERVALLE, lookupKey } from './preise.js';

export const PRODUKTE = Object.freeze({
  plus: Object.freeze({ id: 'saldwell_plus', name: 'Saldwell Plus', description: 'Rechnungen und E-Rechnungen mit Versand, Zahlstatus, Erinnerungen, Angeboten und Serien.' }),
  pro: Object.freeze({ id: 'saldwell_pro', name: 'Saldwell Pro', description: 'Alles aus Plus, dazu bis zu 3 Firmen, Team, Steuerberater-Zugang, DATEV-Export und Mahnungen.' }),
});
const STRIPE_INTERVALL = Object.freeze({ monat: 'month', jahr: 'year' });

/** Alle 8 lookup_keys (je Tarif, Zeitraum, normal und Gründerpreis). */
export const ALLE_KEYS = Object.freeze(PLAENE.flatMap((p) => INTERVALLE.flatMap((i) => [lookupKey(p, i, false), lookupKey(p, i, true)])));

/** Passt ein vorhandener Stripe-Preis zu unserem Soll? */
export function preisPasst(alt, { betrag, intervall }) {
  return Boolean(alt) && alt.unit_amount === betrag && alt.currency === 'eur'
    && alt.recurring?.interval === STRIPE_INTERVALL[intervall] && alt.tax_behavior === 'inclusive';
}

/**
 * Katalog in Stripe herstellen.
 * @param {(methode: string, pfad: string, params?: object, idempotencyKey?: string) => Promise<any>} stripe
 * @param {{ nurPruefen?: boolean, log?: (text: string) => void }} [optionen]
 * @returns {Promise<{ angelegt: string[], fehlt: string[] }>} angelegt bzw. (bei nurPruefen) fehlend: Produkt-IDs und lookup_keys
 */
export async function katalogEinrichten(stripe, { nurPruefen = false, log = () => {} } = {}) {
  const angelegt = [];
  const fehlt = [];

  // Produkte (feste IDs, darum idempotent)
  for (const plan of PLAENE) {
    const p = PRODUKTE[plan];
    try {
      await stripe('GET', `/v1/products/${p.id}`);
      log(`Produkt vorhanden: ${p.name} (${p.id})`);
    } catch (err) {
      if (err?.stripe?.status !== 404) throw err;
      if (nurPruefen) { fehlt.push(p.id); log(`FEHLT: Produkt ${p.name}`); continue; }
      await stripe('POST', '/v1/products', { id: p.id, name: p.name, description: p.description }, `saldwell-produkt-${p.id}`);
      angelegt.push(p.id);
      log(`Produkt angelegt: ${p.name} (${p.id})`);
    }
  }

  // Preise
  const liste = await stripe('GET', '/v1/prices', { lookup_keys: [...ALLE_KEYS], active: true, limit: 20 });
  const vorhanden = new Map((liste?.data ?? []).map((p) => [p.lookup_key, p]));
  for (const plan of PLAENE) {
    for (const intervall of INTERVALLE) {
      for (const gruender of [false, true]) {
        const key = lookupKey(plan, intervall, gruender);
        const betrag = PREISE[plan][intervall][gruender ? 'gruender' : 'normal'];
        const alt = vorhanden.get(key);
        if (preisPasst(alt, { betrag, intervall })) { log(`Preis vorhanden: ${key} = ${betrag} Cent`); continue; }
        if (nurPruefen) { fehlt.push(key); log(`FEHLT oder ANDERS: ${key} = ${betrag} Cent${alt ? ` (jetzt ${alt.unit_amount})` : ''}`); continue; }
        const neu = await stripe('POST', '/v1/prices', {
          product: PRODUKTE[plan].id,
          currency: 'eur',
          unit_amount: betrag,
          tax_behavior: 'inclusive',
          recurring: { interval: STRIPE_INTERVALL[intervall], interval_count: 1 },
          lookup_key: key,
          transfer_lookup_key: alt ? true : undefined,
          nickname: `${PRODUKTE[plan].name} ${intervall === 'jahr' ? 'jährlich' : 'monatlich'}${gruender ? ' (Gründerpreis)' : ''}`,
          metadata: { plan, intervall, gruender: String(gruender) },
        }, `saldwell-preis-${key}-${betrag}`);
        angelegt.push(key);
        log(`Preis angelegt: ${key} = ${betrag} Cent (${neu?.id ?? '?'})${alt ? `, lookup_key von ${alt.id} übertragen` : ''}`);
      }
    }
  }
  return { angelegt, fehlt };
}
