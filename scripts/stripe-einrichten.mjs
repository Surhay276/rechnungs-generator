#!/usr/bin/env node
// Legt in Stripe die Produkte „Saldwell Plus“ und „Saldwell Pro“ und alle 8 Preise an (idempotent).
// Preise in EUR, inkl. USt. (tax_behavior=inclusive), lookup_keys aus server/abo/preise.js.
// Optional: Webhook-Endpunkt anlegen (--webhook https://test.saldwell.com).
//
// Aufruf (Schlüssel nur aus der Umgebung, nie ins Repo):
//   STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-einrichten.mjs
//   STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-einrichten.mjs --webhook https://test.saldwell.com
//   … --pruefen   nur anzeigen, was fehlt, nichts anlegen
//
// Gibt es einen Preis mit dem lookup_key schon mit anderem Betrag, wird ein neuer Preis angelegt und der
// lookup_key übertragen (transfer_lookup_key). Bestehende Abos behalten ihren alten Preis.
import { aboKonfig, STRIPE_API_VERSION } from '../server/abo/konfig.js';
import { stripeAnfrage } from '../server/abo/stripe.js';
import { PREISE, PLAENE, INTERVALLE, lookupKey } from '../server/abo/preise.js';
import { WEBHOOK_EVENTS } from '../server/abo/webhook.js';

const PRODUKTE = Object.freeze({
  plus: { id: 'saldwell_plus', name: 'Saldwell Plus', description: 'Rechnungen und E-Rechnungen mit Versand, Zahlstatus, Erinnerungen, Angeboten und Serien.' },
  pro: { id: 'saldwell_pro', name: 'Saldwell Pro', description: 'Alles aus Plus, dazu bis zu 3 Firmen, Team, Steuerberater-Zugang, DATEV-Export und Mahnungen.' },
});
const STRIPE_INTERVALL = { monat: 'month', jahr: 'year' };

function argument(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? '') : null;
}

async function main() {
  const konfig = aboKonfig(process.env);
  if (!konfig.secretKey) {
    console.error('STRIPE_SECRET_KEY fehlt. Beispiel: STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-einrichten.mjs');
    process.exit(1);
  }
  const nurPruefen = process.argv.includes('--pruefen');
  const stripe = (methode, pfad, params, idempotencyKey) => stripeAnfrage(konfig, methode, pfad, params, { idempotencyKey });
  console.log(`Stripe ${konfig.testmodus ? 'TESTMODUS' : 'LIVE'}, API-Version ${STRIPE_API_VERSION}${nurPruefen ? ', nur prüfen' : ''}`);

  // Produkte (feste IDs, darum idempotent)
  for (const plan of PLAENE) {
    const p = PRODUKTE[plan];
    try {
      await stripe('GET', `/v1/products/${p.id}`);
      console.log(`Produkt vorhanden: ${p.name} (${p.id})`);
    } catch (err) {
      if (err?.stripe?.status !== 404) throw err;
      if (nurPruefen) { console.log(`FEHLT: Produkt ${p.name}`); continue; }
      await stripe('POST', '/v1/products', { id: p.id, name: p.name, description: p.description }, `saldwell-produkt-${p.id}`);
      console.log(`Produkt angelegt: ${p.name} (${p.id})`);
    }
  }

  // Preise
  const keys = PLAENE.flatMap((p) => INTERVALLE.flatMap((i) => [lookupKey(p, i, false), lookupKey(p, i, true)]));
  const liste = await stripe('GET', '/v1/prices', { lookup_keys: keys, active: true, limit: 20 });
  const vorhanden = new Map((liste.data ?? []).map((p) => [p.lookup_key, p]));
  for (const plan of PLAENE) {
    for (const intervall of INTERVALLE) {
      for (const gruender of [false, true]) {
        const key = lookupKey(plan, intervall, gruender);
        const betrag = PREISE[plan][intervall][gruender ? 'gruender' : 'normal'];
        const alt = vorhanden.get(key);
        const passt = alt && alt.unit_amount === betrag && alt.currency === 'eur' && alt.recurring?.interval === STRIPE_INTERVALL[intervall]
          && alt.tax_behavior === 'inclusive';
        if (passt) { console.log(`Preis vorhanden: ${key} = ${betrag} Cent`); continue; }
        if (nurPruefen) { console.log(`FEHLT oder ANDERS: ${key} = ${betrag} Cent${alt ? ` (jetzt ${alt.unit_amount})` : ''}`); continue; }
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
        console.log(`Preis angelegt: ${key} = ${betrag} Cent (${neu.id})${alt ? `, lookup_key von ${alt.id} übertragen` : ''}`);
      }
    }
  }

  // Webhook
  const ziel = argument('--webhook');
  const url = ziel ? `${new URL(ziel).origin}/api/abo/webhook` : null;
  if (url) {
    const endpunkte = await stripe('GET', '/v1/webhook_endpoints', { limit: 100 });
    const da = (endpunkte.data ?? []).find((e) => e.url === url);
    if (da) {
      console.log(`Webhook vorhanden: ${url} (${da.id}). Das Secret steht im Dashboard unter Entwickler > Webhooks.`);
    } else if (!nurPruefen) {
      const neu = await stripe('POST', '/v1/webhook_endpoints', {
        url, enabled_events: [...WEBHOOK_EVENTS], api_version: STRIPE_API_VERSION, description: 'Saldwell Abo',
      });
      console.log(`Webhook angelegt: ${url} (${neu.id})`);
      console.log('Secret jetzt in hPanel als STRIPE_WEBHOOK_SECRET eintragen (wird nur einmal angezeigt):');
      console.log(neu.secret);
    } else {
      console.log(`FEHLT: Webhook ${url}`);
    }
  }

  console.log('');
  console.log('Webhook (falls nicht mit --webhook angelegt): Dashboard > Entwickler > Webhooks > Endpunkt hinzufügen');
  console.log('  URL:          https://<host>/api/abo/webhook');
  console.log(`  API-Version:  ${STRIPE_API_VERSION}`);
  console.log(`  Events:       ${WEBHOOK_EVENTS.join(', ')}`);
  console.log('  Secret (whsec_…) in hPanel als STRIPE_WEBHOOK_SECRET eintragen.');
}

main().catch((err) => {
  console.error('Fehler:', err?.stripe ?? err?.message ?? err);
  process.exit(1);
});
