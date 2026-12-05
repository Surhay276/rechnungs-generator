// Beim Serverstart den Stripe-Katalog herstellen (Produkte und Preise, server/abo/katalog.js).
// Läuft nur mit STRIPE_SECRET_KEY, im Hintergrund und ohne den Start aufzuhalten. Ein Fehler (z. B. Netz
// oder falscher Schlüssel) landet nur im Log; der Kauf zeigt dann wie bisher eine freundliche Fehlermeldung.
// Abschalten: STRIPE_KATALOG_AUTO=0 (z. B. wenn der Katalog von Hand im Dashboard gepflegt wird).
import { aboKonfig } from './konfig.js';
import { stripeAnfrage } from './stripe.js';
import { katalogEinrichten } from './katalog.js';

/**
 * @param {Record<string, string|undefined>} env
 * @param {{ log?: { info: Function, warn: Function }, fetch?: typeof fetch }} [optionen]
 * @returns {Promise<{ angelegt: string[], fehlt: string[] }|null>} null, wenn nichts zu tun war oder es scheiterte
 */
export async function katalogBeimStart(env, { log = console, fetch: f } = {}) {
  const konfig = aboKonfig(env);
  if (!konfig.secretKey || String(env.STRIPE_KATALOG_AUTO ?? '').trim() === '0') return null;
  const stripe = (methode, pfad, params, idempotencyKey) => stripeAnfrage(konfig, methode, pfad, params, { idempotencyKey, fetch: f });
  try {
    const r = await katalogEinrichten(stripe);
    log.info(`Stripe-Katalog (${konfig.testmodus ? 'Test' : 'live'}): ${r.angelegt.length ? `angelegt ${r.angelegt.join(', ')}` : 'vollständig'}`);
    return r;
  } catch (err) {
    // Nie den Schlüssel loggen, nur Status und Code
    log.warn(`Stripe-Katalog konnte nicht angelegt werden: ${err?.stripe?.status ?? ''} ${err?.stripe?.code ?? err?.message ?? 'unbekannt'}`.trim());
    return null;
  }
}
