// Stripe-Client ohne SDK, Konfiguration, Mail-Vorlagen und Routen ohne Datenbank (Phase H, Teil B).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  formKodieren, formPaare, stripeAnfrage, pruefeSignatur, signaturKopf, signaturBerechnen, signaturKopfLesen,
  periodenEnde, rechnungAbo, rechnungAboMetadaten, aboLookupKey, istNichtGefunden,
} from '../abo/stripe.js';
import { aboKonfig, STRIPE_API_VERSION } from '../abo/konfig.js';
import { aboPlugin, aboBeenden, bestellHinweis, aboAusgabe } from '../abo/index.js';
import { zeitpunktPruefen } from '../abo/vertrag.js';
import { zahlungFehlgeschlagenMail, vertragEingangMail, vertragKopieMail, euroText } from '../abo/vorlagen.js';
import { kontoPlugin } from '../auth/index.js';
import { buildApp } from '../app.js';
import { OEFFENTLICHE_KONTO_SEITEN, istOeffentlicheKontoSeite } from '../konto-seiten.js';
import { fakeStripe, TEST_ENV, webhookSenden, stripeEvent } from './abo-hilfen.js';

const GEDANKENSTRICH = /[–—]| - /u;

// ---------- Formular-Kodierung ----------

test('formKodieren: verschachtelte Objekte und Listen wie Stripe', () => {
  const text = formKodieren({
    mode: 'subscription',
    line_items: [{ price: 'price_1', quantity: 1 }],
    metadata: { userId: 'U1', gruender: 'true' },
    custom_text: { submit: { message: 'Hallo & Tschüss' } },
    tax_id_collection: { enabled: true },
    leer: null,
    weg: undefined,
  });
  const p = Object.fromEntries(new URLSearchParams(text));
  assert.deepEqual(p, {
    mode: 'subscription',
    'line_items[0][price]': 'price_1',
    'line_items[0][quantity]': '1',
    'metadata[userId]': 'U1',
    'metadata[gruender]': 'true',
    'custom_text[submit][message]': 'Hallo & Tschüss',
    'tax_id_collection[enabled]': 'true',
  });
  assert.match(text, /line_items%5B0%5D%5Bprice%5D=price_1/);
  assert.deepEqual(formPaare({ a: [['x', 'y']] }), [['a[0][0]', 'x'], ['a[0][1]', 'y']]);
  assert.deepEqual(formPaare({ d: new Date(1_700_000_000_500) }), [['d', '1700000000']]);
  assert.equal(formKodieren(undefined), '');
});

// ---------- Signatur ----------

const SECRET = 'whsec_test_geheim';
const roh = Buffer.from(JSON.stringify({ id: 'evt_1', type: 'invoice.paid', created: 1, data: { object: {} } }));

test('pruefeSignatur: gültige Signatur liefert das Event', () => {
  const jetzt = new Date();
  const t = Math.floor(jetzt.getTime() / 1000);
  const event = pruefeSignatur(roh, signaturKopf(roh, SECRET, t), SECRET, { jetzt });
  assert.equal(event.id, 'evt_1');
  // mehrere v1 (Secret wird gerade gewechselt) und v0 werden akzeptiert bzw. übergangen
  const kopf = `t=${t},v1=${'0'.repeat(64)},v1=${signaturBerechnen(roh, t, SECRET)},v0=abc`;
  assert.equal(pruefeSignatur(roh, kopf, SECRET, { jetzt }).type, 'invoice.paid');
});

test('pruefeSignatur: falsche, fehlende und zu alte Signatur → 400 invalid_signature', () => {
  const jetzt = new Date();
  const t = Math.floor(jetzt.getTime() / 1000);
  const fehler = (fn) => assert.throws(fn, (e) => e.statusCode === 400 && e.code === 'invalid_signature');
  fehler(() => pruefeSignatur(roh, signaturKopf(roh, 'whsec_anderes', t), SECRET, { jetzt }));
  fehler(() => pruefeSignatur(Buffer.from(`${roh} `), signaturKopf(roh, SECRET, t), SECRET, { jetzt }));
  fehler(() => pruefeSignatur(roh, '', SECRET, { jetzt }));
  fehler(() => pruefeSignatur(roh, `t=${t}`, SECRET, { jetzt }));
  fehler(() => pruefeSignatur(roh, signaturKopf(roh, SECRET, t), '', { jetzt }));
  fehler(() => pruefeSignatur(roh, signaturKopf(roh, SECRET, t - 301), SECRET, { jetzt }));
  fehler(() => pruefeSignatur(roh, signaturKopf(roh, SECRET, t + 301), SECRET, { jetzt }));
  // innerhalb der Toleranz ok, eigene Toleranz greift
  assert.ok(pruefeSignatur(roh, signaturKopf(roh, SECRET, t - 299), SECRET, { jetzt }));
  fehler(() => pruefeSignatur(roh, signaturKopf(roh, SECRET, t - 20), SECRET, { jetzt, toleranzSek: 10 }));
  // gültig signiert, aber kein Event
  const kaputt = Buffer.from('{"x":1}');
  fehler(() => pruefeSignatur(kaputt, signaturKopf(kaputt, SECRET, t), SECRET, { jetzt }));
  assert.deepEqual(signaturKopfLesen('t=12,v1=zz,foo'), { t: 12, v1: [] });
});

// ---------- Anfragen ----------

test('stripeAnfrage: POST form-kodiert mit Idempotency-Key, Version und Bearer', async () => {
  const s = fakeStripe({ 'POST /v1/checkout/sessions': { id: 'cs_1', url: 'https://checkout.stripe.test/x' } });
  const konfig = aboKonfig(TEST_ENV);
  const r = await stripeAnfrage(konfig, 'POST', '/v1/checkout/sessions', { mode: 'subscription', a: { b: [1] } }, { fetch: s.fetch, idempotencyKey: 'k1' });
  assert.equal(r.id, 'cs_1');
  const [a] = s.aufrufe;
  assert.equal(a.kopf.Authorization, `Bearer ${TEST_ENV.STRIPE_SECRET_KEY}`);
  assert.equal(a.kopf['Stripe-Version'], STRIPE_API_VERSION);
  assert.equal(a.kopf['Idempotency-Key'], 'k1');
  assert.equal(a.kopf['Content-Type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(a.params, { mode: 'subscription', 'a[b][0]': '1' });
  // ohne eigenen Schlüssel: zufällig, je Aufruf anders
  await stripeAnfrage(konfig, 'POST', '/v1/checkout/sessions', {}, { fetch: s.fetch });
  await stripeAnfrage(konfig, 'POST', '/v1/checkout/sessions', {}, { fetch: s.fetch });
  assert.notEqual(s.aufrufe[1].kopf['Idempotency-Key'], s.aufrufe[2].kopf['Idempotency-Key']);
});

test('stripeAnfrage: GET mit Query, Fehler → 502 stripe_error, ohne Schlüssel 503', async () => {
  const s = fakeStripe({ 'GET /v1/prices': { data: [] } });
  const konfig = aboKonfig(TEST_ENV);
  await stripeAnfrage(konfig, 'GET', '/v1/prices', { lookup_keys: ['a', 'b'], active: true }, { fetch: s.fetch });
  assert.deepEqual(s.aufrufe[0].params, { 'lookup_keys[0]': 'a', 'lookup_keys[1]': 'b', active: 'true' });
  assert.equal(s.aufrufe[0].kopf['Idempotency-Key'], undefined);
  await assert.rejects(stripeAnfrage(konfig, 'GET', '/v1/subscriptions/sub_x', undefined, { fetch: s.fetch }),
    (e) => e.statusCode === 502 && e.code === 'stripe_error' && istNichtGefunden(e));
  const kaputt = async () => { throw new Error('Netz weg'); };
  await assert.rejects(stripeAnfrage(konfig, 'GET', '/v1/x', undefined, { fetch: kaputt }),
    (e) => e.statusCode === 502 && e.stripe.type === 'network');
  await assert.rejects(stripeAnfrage(aboKonfig({}), 'GET', '/v1/x', undefined, { fetch: s.fetch }),
    (e) => e.statusCode === 503 && e.code === 'purchase_unavailable');
});

test('Stripe-Objekte robust lesen (alte und neue API-Versionen)', () => {
  assert.equal(periodenEnde({ items: { data: [{ current_period_end: 200 }, { current_period_end: 300 }] }, current_period_end: 100 }), 300);
  assert.equal(periodenEnde({ items: { data: [{}] }, current_period_end: 100 }), 100);
  assert.equal(periodenEnde({}), null);
  assert.equal(rechnungAbo({ parent: { subscription_details: { subscription: 'sub_neu' } } }), 'sub_neu');
  assert.equal(rechnungAbo({ subscription: 'sub_alt' }), 'sub_alt');
  assert.equal(rechnungAbo({ subscription: { id: 'sub_obj' } }), 'sub_obj');
  assert.equal(rechnungAbo({}), null);
  assert.deepEqual(rechnungAboMetadaten({ parent: { subscription_details: { metadata: { userId: 'U' } } } }), { userId: 'U' });
  assert.equal(aboLookupKey({ items: { data: [{ price: { lookup_key: 'saldwell_pro_jahr' } }] } }), 'saldwell_pro_jahr');
});

// ---------- Konfiguration ----------

test('aboKonfig: Kauf nur mit Schlüssel, Testmodus, Gründer-Grenze, APP_ORIGIN', () => {
  const leer = aboKonfig({});
  assert.equal(leer.kaufMoeglich, false);
  assert.equal(leer.testmodus, false);
  assert.equal(leer.gruenderMax, 100);
  assert.equal(leer.appOrigin, null);
  const k = aboKonfig({ ...TEST_ENV, GRUENDER_MAX: '5', APP_ORIGIN: 'https://test.saldwell.com/pfad' });
  assert.equal(k.kaufMoeglich, true);
  assert.equal(k.testmodus, true);
  assert.equal(k.gruenderMax, 5);
  assert.equal(k.appOrigin, 'https://test.saldwell.com');
  assert.equal(aboKonfig({ STRIPE_SECRET_KEY: 'sk_live_x' }).testmodus, false);
  assert.equal(aboKonfig({ GRUENDER_MAX: 'abc' }).gruenderMax, 100);
  assert.equal(aboKonfig({ GRUENDER_MAX: '0' }).gruenderMax, 0);
});

// ---------- Texte ----------

test('Texte: Bestellhinweis, Mails in DE/EN/TR ohne Gedankenstriche', () => {
  for (const locale of ['de', 'en', 'tr']) {
    const h = bestellHinweis({ plan: 'plus', intervall: 'monat', gruender: true, locale });
    assert.ok(h.includes('3,99 €'), h);
    assert.ok(h.length <= 1200);
    assert.doesNotMatch(h, GEDANKENSTRICH);
    const m = zahlungFehlgeschlagenMail({ locale, link: 'https://test.saldwell.com/konto/abo.html', betragCents: 899 });
    assert.ok(m.text.includes('8,99 €'));
    assert.doesNotMatch(m.text, GEDANKENSTRICH);
    for (const kind of ['kuendigung', 'widerruf']) {
      const e = vertragEingangMail({
        locale, kind,
        daten: { name: 'Ada <b>', email: 'ada@example.test', art: 'ordentlich', zeitpunkt: 'naechstmoeglich', grund: 'Zu teuer' },
        eingegangenAm: new Date('2026-12-05T13:03:12Z'),
        ergebnis: { art: 'gekuendigt', endetAm: new Date('2027-01-05T00:00:00Z') },
      });
      assert.match(e.text, /05\.12\.2026|05\/12\/2026/);
      assert.match(e.text, /14:03:12/); // Berliner Zeit (MEZ)
      assert.ok(e.html.includes('Ada &lt;b&gt;'));
      assert.doesNotMatch(e.text, GEDANKENSTRICH);
    }
  }
  assert.ok(bestellHinweis({ plan: 'pro', intervall: 'jahr', gruender: false, locale: 'de' }).includes('143,99 €'));
  const kopie = vertragKopieMail({ kind: 'widerruf', daten: { name: 'A', email: 'a@example.test' }, eingegangenAm: new Date(), outcome: 'beendet', noticeId: 'N1' });
  assert.match(kopie.text, /Erstattung bitte von Hand/);
  assert.equal(euroText(-5), '-0,05 €');
});

test('zeitpunktPruefen und aboAusgabe', () => {
  assert.equal(zeitpunktPruefen('naechstmoeglich'), 'naechstmoeglich');
  assert.equal(zeitpunktPruefen('2027-02-28'), '2027-02-28');
  assert.equal(zeitpunktPruefen('2027-02-30'), null);
  assert.equal(zeitpunktPruefen('morgen'), null);
  assert.equal(aboAusgabe(null), null);
  assert.equal(aboAusgabe({ stripe_customer_id: 'cus', stripe_subscription_id: null }), null);
  assert.deepEqual(aboAusgabe({
    stripe_subscription_id: 'sub', status: 'active', plan: 'pro', intervall: 'jahr', founder: 1,
    current_period_end: new Date('2027-01-01T00:00:00Z'), cancel_at_period_end: 0,
  }), { plan: 'pro', intervall: 'jahr', status: 'active', gruender: true, laeuftBis: '2027-01-01T00:00:00.000Z', kuendigungZumEnde: false });
});

test('aboBeenden: ohne STRIPE_SECRET_KEY ein No-op (keine Datenbank, kein Stripe)', async () => {
  const pool = { query: async () => { throw new Error('darf nicht aufgerufen werden'); } };
  assert.deepEqual(await aboBeenden(pool, 'U1', { env: {} }), { beendet: false });
});

// ---------- Routen ohne Datenbank ----------

async function appOhneDb(env = TEST_ENV) {
  const app = Fastify({ logger: false });
  app.setErrorHandler((err, request, reply) => {
    const status = err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    return reply.code(status).send({ error: err.message, status, code: err.code });
  });
  await app.register(kontoPlugin, { pool: null, mailer: null, appOrigin: TEST_ENV.APP_ORIGIN, production: false });
  const pool = { query: async () => { throw new Error('keine Datenbank'); } };
  await app.register(aboPlugin, { pool, env, fetch: fakeStripe().fetch, plan: {}, rechnung: {} });
  await app.ready();
  return app;
}

test('Webhook: ohne CSRF-Prüfung erreichbar, falsche Signatur 400, ohne Secret 503', async () => {
  const app = await appOhneDb();
  const event = stripeEvent('invoice.paid', { id: 'in_1' });
  const falsch = await webhookSenden(app, event, { secret: 'whsec_falsch' });
  assert.equal(falsch.statusCode, 400);
  assert.equal(falsch.json().code, 'invalid_signature');
  const ohneKopf = await app.inject({ method: 'POST', url: '/api/abo/webhook', payload: '{}', headers: { 'content-type': 'application/json' } });
  assert.equal(ohneKopf.statusCode, 400);
  const alt = await webhookSenden(app, event, { t: Math.floor(Date.now() / 1000) - 3600 });
  assert.equal(alt.statusCode, 400);
  // Text statt JSON: roher Körper, Signatur trotzdem Pflicht
  const text = await app.inject({ method: 'POST', url: '/api/abo/webhook', payload: 'x', headers: { 'content-type': 'text/plain' } });
  assert.equal(text.statusCode, 400);
  await app.close();

  const ohneSecret = await appOhneDb({ STRIPE_SECRET_KEY: TEST_ENV.STRIPE_SECRET_KEY });
  assert.equal((await webhookSenden(ohneSecret, event)).statusCode, 503);
  await ohneSecret.close();
});

test('CSRF bleibt für Checkout und Vertrag, Eingaben werden geprüft', async () => {
  const app = await appOhneDb();
  assert.equal((await app.inject({ method: 'POST', url: '/api/abo/checkout', payload: {} })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/vertrag/widerruf', payload: { name: 'A', email: 'a@example.test' } })).statusCode, 403);
  const h = { origin: TEST_ENV.APP_ORIGIN };
  assert.equal((await app.inject({ method: 'POST', url: '/api/abo/checkout', payload: {}, headers: h })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/abo/portal', headers: h })).statusCode, 401);
  assert.equal((await app.inject({ method: 'GET', url: '/api/abo' })).statusCode, 401);
  const k = (payload) => app.inject({ method: 'POST', url: '/api/vertrag/kuendigung', payload, headers: h });
  assert.equal((await k({ art: 'ordentlich', name: 'A', email: 'kaputt', zeitpunkt: 'naechstmoeglich' })).json().code, 'invalid_email');
  assert.equal((await k({ art: 'ordentlich', name: '  ', email: 'a@example.test', zeitpunkt: 'naechstmoeglich' })).json().code, 'name_required');
  assert.equal((await k({ art: 'ordentlich', name: 'A', email: 'a@example.test', zeitpunkt: 'gestern' })).json().code, 'invalid_date');
  assert.equal((await k({ art: 'sofort', name: 'A', email: 'a@example.test', zeitpunkt: 'naechstmoeglich' })).json().code, 'invalid_request');
  assert.equal((await k({ art: 'ordentlich', name: 'A', email: 'a@example.test', zeitpunkt: 'naechstmoeglich', extra: 1 })).statusCode, 400);
  await app.close();
});

test('Konto-Seiten: Kündigen und Widerrufen ohne Anmeldung, nie umgeleitet', async () => {
  assert.ok(OEFFENTLICHE_KONTO_SEITEN.includes('/konto/kuendigen.html'));
  assert.ok(OEFFENTLICHE_KONTO_SEITEN.includes('/konto/widerrufen.html'));
  assert.ok(istOeffentlicheKontoSeite('/konto/kuendigen.html?lang=en'));
  assert.equal(istOeffentlicheKontoSeite('/konto/abo.html'), false);
  const app = await buildApp({ logger: false });
  for (const url of ['/konto/kuendigen.html', '/konto/widerrufen.html']) {
    const r = await app.inject({ method: 'GET', url });
    assert.notEqual(r.statusCode, 302, url);
    assert.notEqual(r.statusCode, 401, url);
  }
  await app.close();
});
