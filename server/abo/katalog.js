// Stripe-Katalog: Produkte „Saldwell Plus“ und „Saldwell Pro“ mit allen 8 Preisen (EUR, inkl. USt.,
// lookup_keys aus preise.js) und zwei Kundenportal-Konfigurationen (normal, Gründer). Idempotent: legt nur an, was fehlt oder nicht passt. Genutzt vom Server beim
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
  // Kundenportal: zwei Konfigurationen, damit niemand im Portal auf einen Preis der anderen Gruppe wechselt
  // (Gründerpreis nur für Gründer-Abos). index.js wählt je Abo die passende (portalKonfiguration).
  const preisIds = new Map();
  const neuGelesen = await stripe('GET', '/v1/prices', { lookup_keys: [...ALLE_KEYS], active: true, limit: 20 });
  for (const p of neuGelesen?.data ?? []) preisIds.set(p.lookup_key, p.id);
  const konfigs = await stripe('GET', '/v1/billing_portal/configurations', { active: true, limit: 100 });
  for (const gruppe of PORTAL_GRUPPEN) {
    const da = (konfigs?.data ?? []).find((k) => k?.metadata?.saldwell_portal === gruppe);
    if (da) { log(`Kundenportal vorhanden: ${gruppe} (${da.id})`); continue; }
    if (nurPruefen) { fehlt.push(`portal_${gruppe}`); log(`FEHLT: Kundenportal ${gruppe}`); continue; }
    const params = portalParameter(gruppe, preisIds);
    if (!params) { log(`Kundenportal ${gruppe} übersprungen: Preise fehlen`); continue; }
    const neu = await stripe('POST', '/v1/billing_portal/configurations', params, `saldwell-portal-${gruppe}-v1`);
    angelegt.push(`portal_${gruppe}`);
    log(`Kundenportal angelegt: ${gruppe} (${neu?.id ?? '?'})`);
  }
  return { angelegt, fehlt };
}

/** Portal-Gruppen: normale Preise und Gründerpreise. */
export const PORTAL_GRUPPEN = Object.freeze(['normal', 'gruender']);
export const AGB_URL = 'https://saldwell.com/nutzungsbedingungen.html';
export const DATENSCHUTZ_URL = 'https://saldwell.com/datenschutz.html';

/**
 * Parameter für POST /v1/billing_portal/configurations einer Gruppe. Zahlungsart und Rechnungsadresse ändern,
 * Kündigung zum Laufzeitende, Wechsel nur zwischen den 4 Preisen der Gruppe, kein Rechnungsverlauf (Saldwell
 * zeigt die eigenen E-Rechnungen). null, wenn ein Preis noch fehlt.
 * @param {'normal'|'gruender'} gruppe
 * @param {Map<string, string>} preisIds lookup_key → price_…
 */
export function portalParameter(gruppe, preisIds) {
  const g = gruppe === 'gruender';
  const produkte = [];
  for (const plan of PLAENE) {
    const prices = INTERVALLE.map((i) => preisIds.get(lookupKey(plan, i, g)));
    if (prices.some((id) => !id)) return null;
    produkte.push({ product: PRODUKTE[plan].id, prices });
  }
  return {
    business_profile: { privacy_policy_url: DATENSCHUTZ_URL, terms_of_service_url: AGB_URL },
    features: {
      customer_update: { enabled: true, allowed_updates: ['name', 'address', 'tax_id'] },
      invoice_history: { enabled: false },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
      subscription_update: {
        enabled: true, default_allowed_updates: ['price'], proration_behavior: 'create_prorations', products: produkte,
      },
    },
    metadata: { saldwell_portal: gruppe },
  };
}

/**
 * ID der Portal-Konfiguration für ein Abo (Gründer oder nicht). Ohne passende Konfiguration null:
 * dann nutzt Stripe die Standard-Konfiguration aus dem Dashboard.
 * @param {(methode: string, pfad: string, params?: object) => Promise<any>} stripe
 * @param {boolean} gruender
 */
export async function portalKonfiguration(stripe, gruender) {
  const konfigs = await stripe('GET', '/v1/billing_portal/configurations', { active: true, limit: 100 });
  const gruppe = gruender ? 'gruender' : 'normal';
  return (konfigs?.data ?? []).find((k) => k?.metadata?.saldwell_portal === gruppe)?.id ?? null;
}
