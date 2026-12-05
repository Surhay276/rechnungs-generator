// Stripe-Katalog (server/abo/katalog.js, katalog-start.js): idempotent, legt nur Fehlendes an, Start ohne Schlüssel tut nichts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { katalogEinrichten, ALLE_KEYS, preisPasst, portalKonfiguration } from '../abo/katalog.js';
import { katalogBeimStart } from '../abo/katalog-start.js';
import { PREISE } from '../abo/preise.js';

function falschesStripe({ produkte = new Set(), preise = [], portale = [] } = {}) {
  const aufrufe = [];
  const angelegtePreise = [];
  const stripe = async (methode, pfad, params) => {
    aufrufe.push({ methode, pfad, params });
    if (methode === 'GET' && pfad.startsWith('/v1/products/')) {
      if (produkte.has(pfad.split('/').pop())) return { id: pfad.split('/').pop() };
      const err = new Error('nicht da'); err.stripe = { status: 404 }; throw err;
    }
    if (methode === 'GET' && pfad === '/v1/prices') return { data: [...preise, ...angelegtePreise] };
    if (methode === 'POST' && pfad === '/v1/products') { produkte.add(params.id); return { id: params.id }; }
    if (methode === 'POST' && pfad === '/v1/prices') {
      const p = { id: `price_${params.lookup_key}`, lookup_key: params.lookup_key };
      angelegtePreise.push(p);
      return p;
    }
    if (methode === 'GET' && pfad === '/v1/billing_portal/configurations') return { data: portale };
    if (methode === 'POST' && pfad === '/v1/billing_portal/configurations') {
      const k = { id: `bpc_${params.metadata.saldwell_portal}`, metadata: params.metadata };
      portale.push(k);
      return k;
    }
    throw new Error(`unerwartet ${methode} ${pfad}`);
  };
  return { stripe, aufrufe };
}

test('Katalog: leeres Konto bekommt 2 Produkte und 8 Preise inkl. USt.', async () => {
  const { stripe, aufrufe } = falschesStripe();
  const r = await katalogEinrichten(stripe);
  assert.deepEqual(r.angelegt.slice(0, 2), ['saldwell_plus', 'saldwell_pro']);
  assert.equal(r.angelegt.length, 12);
  assert.deepEqual(r.angelegt.slice(-2), ['portal_normal', 'portal_gruender']);
  // Portal Gründer bietet nur Gründerpreise an, normal nur normale
  const portale = aufrufe.filter((a) => a.methode === 'POST' && a.pfad === '/v1/billing_portal/configurations');
  const gr = portale.find((a) => a.params.metadata.saldwell_portal === 'gruender').params.features.subscription_update.products;
  assert.ok(gr.every((p) => p.prices.every((id) => id.endsWith('_gruender'))));
  const no = portale.find((a) => a.params.metadata.saldwell_portal === 'normal').params.features.subscription_update.products;
  assert.ok(no.every((p) => p.prices.every((id) => !id.endsWith('_gruender'))));
  assert.equal(portale[0].params.features.invoice_history.enabled, false);
  assert.equal(portale[0].params.features.subscription_cancel.mode, 'at_period_end');
  assert.equal(await portalKonfiguration(stripe, true), 'bpc_gruender');
  assert.equal(await portalKonfiguration(stripe, false), 'bpc_normal');
  const preise = aufrufe.filter((a) => a.methode === 'POST' && a.pfad === '/v1/prices');
  assert.equal(preise.length, 8);
  assert.ok(preise.every((p) => p.params.tax_behavior === 'inclusive' && p.params.currency === 'eur'));
  const plusMonat = preise.find((p) => p.params.lookup_key === 'saldwell_plus_monat');
  assert.equal(plusMonat.params.unit_amount, PREISE.plus.monat.normal);
  assert.equal(plusMonat.params.recurring.interval, 'month');
  assert.equal(ALLE_KEYS.length, 8);
});

test('Katalog: vollständiges Konto bleibt unverändert, abweichender Preis wird neu angelegt und der Key übertragen', async () => {
  const preise = ALLE_KEYS.map((key) => {
    const [, plan, intervall, g] = key.split('_');
    return { id: `price_${key}`, lookup_key: key, unit_amount: PREISE[plan][intervall][g ? 'gruender' : 'normal'], currency: 'eur', recurring: { interval: intervall === 'jahr' ? 'year' : 'month' }, tax_behavior: 'inclusive' };
  });
  const portale = [{ id: 'bpc_n', metadata: { saldwell_portal: 'normal' } }, { id: 'bpc_g', metadata: { saldwell_portal: 'gruender' } }];
  const voll = falschesStripe({ produkte: new Set(['saldwell_plus', 'saldwell_pro']), preise, portale });
  assert.deepEqual(await katalogEinrichten(voll.stripe), { angelegt: [], fehlt: [] });
  assert.ok(voll.aufrufe.every((a) => a.methode === 'GET'));

  preise[0] = { ...preise[0], unit_amount: 999 };
  const anders = falschesStripe({ produkte: new Set(['saldwell_plus', 'saldwell_pro']), preise, portale });
  const r = await katalogEinrichten(anders.stripe);
  assert.deepEqual(r.angelegt, [preise[0].lookup_key]);
  assert.equal(anders.aufrufe.filter((a) => a.methode === 'POST').at(-1).params.transfer_lookup_key, true);
  assert.equal(preisPasst(preise[0], { betrag: 999, intervall: 'monat' }), true);
});

test('Katalog nur prüfen: legt nichts an, meldet Fehlendes', async () => {
  const { stripe, aufrufe } = falschesStripe();
  const r = await katalogEinrichten(stripe, { nurPruefen: true });
  assert.equal(r.angelegt.length, 0);
  assert.equal(r.fehlt.length, 12);
  assert.ok(aufrufe.every((a) => a.methode === 'GET'));
});

test('Start: ohne Schlüssel oder mit STRIPE_KATALOG_AUTO=0 nichts, Fehler nur als Warnung ohne Schlüssel', async () => {
  let anfragen = 0;
  const fetch = async () => { anfragen += 1; throw new Error('kein Netz'); };
  const log = { infos: [], warns: [], info(t) { this.infos.push(t); }, warn(t) { this.warns.push(t); } };
  assert.equal(await katalogBeimStart({}, { log, fetch }), null);
  assert.equal(await katalogBeimStart({ STRIPE_SECRET_KEY: 'sk_test_abc', STRIPE_KATALOG_AUTO: '0' }, { log, fetch }), null);
  assert.equal(anfragen, 0);
  assert.equal(await katalogBeimStart({ STRIPE_SECRET_KEY: 'sk_test_geheim123' }, { log, fetch }), null);
  assert.equal(anfragen, 1);
  assert.equal(log.warns.length, 1);
  assert.ok(!log.warns[0].includes('sk_test_geheim123'));
});
