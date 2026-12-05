#!/usr/bin/env node
// Legt in Stripe die Produkte „Saldwell Plus“ und „Saldwell Pro“ und alle 8 Preise an (idempotent,
// Logik in server/abo/katalog.js; der Server macht das beim Start auch selbst).
// Preise in EUR, inkl. USt. (tax_behavior=inclusive), lookup_keys aus server/abo/preise.js.
// Optional: Webhook-Endpunkt anlegen (--webhook https://test.saldwell.com).
//
// Aufruf (Schlüssel nur aus der Umgebung, nie ins Repo):
//   STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-einrichten.mjs
//   STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-einrichten.mjs --webhook https://test.saldwell.com
//   … --pruefen   nur anzeigen, was fehlt, nichts anlegen
import { aboKonfig, STRIPE_API_VERSION } from '../server/abo/konfig.js';
import { stripeAnfrage } from '../server/abo/stripe.js';
import { katalogEinrichten } from '../server/abo/katalog.js';
import { WEBHOOK_EVENTS } from '../server/abo/webhook.js';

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

  await katalogEinrichten(stripe, { nurPruefen, log: (t) => console.log(t) });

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
