// Planlogik ohne Datenbank (Phase H, TP22): wirksamerPlan in allen Fällen, Upgrade-Links, Hinweis-Mail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wirksamerPlan, aboGilt, AKTIVE_STATUS } from '../abo/plan.js';
import { testphaseEndetMail, aboLink, datumText } from '../abo/mails.js';
import { UPGRADE_URL, upgradeUrlFuer, pruefeFunktion } from '../plus/tarif.js';
import { sichereUpgradeUrl, aboUrl, ABO_URL } from '../../konto/js/tarife.js';

const JETZT = new Date('2026-12-05T10:00:00Z');
const TAG = 864e5;
const spaeter = (tage) => new Date(JETZT.getTime() + tage * TAG);
const abo = (over = {}) => ({ plan: 'pro', status: 'active', current_period_end: spaeter(20), cancel_at_period_end: 0, ...over });

test('wirksamerPlan: ohne alles free', () => {
  assert.deepEqual(wirksamerPlan({}, JETZT), { plan: 'free', quelle: 'free' });
  assert.deepEqual(wirksamerPlan(undefined, JETZT), { plan: 'free', quelle: 'free' });
});

test('wirksamerPlan: manueller Tarif geht vor Abo und Testphase, auch manuell free', () => {
  assert.deepEqual(wirksamerPlan({ planManual: 'pro', trialEndsAt: spaeter(5), abo: abo({ plan: 'plus' }) }, JETZT),
    { plan: 'pro', quelle: 'manuell' });
  assert.deepEqual(wirksamerPlan({ planManual: 'free', trialEndsAt: spaeter(5), abo: abo() }, JETZT),
    { plan: 'free', quelle: 'manuell' });
  // Unbekannter Wert zählt nicht
  assert.deepEqual(wirksamerPlan({ planManual: 'gold' }, JETZT), { plan: 'free', quelle: 'free' });
});

test('wirksamerPlan: active, trialing und past_due gelten, Abo geht vor Testphase', () => {
  assert.deepEqual([...AKTIVE_STATUS], ['active', 'trialing', 'past_due']);
  for (const status of AKTIVE_STATUS) {
    assert.deepEqual(wirksamerPlan({ abo: abo({ status }), trialEndsAt: spaeter(3) }, JETZT), { plan: 'pro', quelle: 'abo' }, status);
  }
  assert.deepEqual(wirksamerPlan({ abo: abo({ plan: 'plus' }) }, JETZT), { plan: 'plus', quelle: 'abo' });
});

test('wirksamerPlan: canceled, incomplete, unpaid, paused und Abo ohne Tarif gelten nicht', () => {
  for (const status of ['canceled', 'incomplete', 'incomplete_expired', 'unpaid', 'paused', null, undefined]) {
    assert.deepEqual(wirksamerPlan({ abo: abo({ status }) }, JETZT), { plan: 'free', quelle: 'free' }, String(status));
    // Läuft daneben noch die Testphase, gilt sie
    assert.deepEqual(wirksamerPlan({ abo: abo({ status }), trialEndsAt: spaeter(1) }, JETZT), { plan: 'plus', quelle: 'test' });
  }
  assert.deepEqual(wirksamerPlan({ abo: abo({ plan: null }) }, JETZT), { plan: 'free', quelle: 'free' });
});

test('wirksamerPlan: gekündigt zum Laufzeitende bleibt bis zum Ende, danach nicht mehr', () => {
  assert.deepEqual(wirksamerPlan({ abo: abo({ cancel_at_period_end: 1, current_period_end: spaeter(1) }) }, JETZT),
    { plan: 'pro', quelle: 'abo' });
  assert.deepEqual(wirksamerPlan({ abo: abo({ cancel_at_period_end: 1, current_period_end: spaeter(-1) }) }, JETZT),
    { plan: 'free', quelle: 'free' });
  // Nicht gekündigt: Stripe verlängert, ein vergangenes Periodenende allein beendet nichts
  assert.equal(aboGilt(abo({ current_period_end: spaeter(-1) }), JETZT), true);
  // camelCase geht auch
  assert.equal(aboGilt({ plan: 'plus', status: 'active', cancelAtPeriodEnd: true, currentPeriodEnd: spaeter(-1).toISOString() }, JETZT), false);
});

test('wirksamerPlan: Testphase läuft (plus) und abgelaufen (free), Grenze genau am Ende', () => {
  assert.deepEqual(wirksamerPlan({ trialEndsAt: spaeter(29) }, JETZT), { plan: 'plus', quelle: 'test' });
  assert.deepEqual(wirksamerPlan({ trialEndsAt: spaeter(29).toISOString() }, JETZT), { plan: 'plus', quelle: 'test' });
  assert.deepEqual(wirksamerPlan({ trialEndsAt: JETZT }, JETZT), { plan: 'free', quelle: 'free' });
  assert.deepEqual(wirksamerPlan({ trialEndsAt: spaeter(-1) }, JETZT), { plan: 'free', quelle: 'free' });
  assert.deepEqual(wirksamerPlan({ trialEndsAt: 'kaputt' }, JETZT), { plan: 'free', quelle: 'free' });
});

test('wirksamerPlan: Schalter aus ändert nichts an der Rechnung (ohne Schalter startet nur keine Testphase)', () => {
  const vorher = process.env.TARIFE_DURCHSETZEN;
  try {
    const faelle = [{}, { trialEndsAt: spaeter(3) }, { abo: abo() }, { planManual: 'plus' }];
    process.env.TARIFE_DURCHSETZEN = '1';
    const an = faelle.map((f) => wirksamerPlan(f, JETZT));
    delete process.env.TARIFE_DURCHSETZEN;
    const aus = faelle.map((f) => wirksamerPlan(f, JETZT));
    assert.deepEqual(aus, an);
    // Ohne Schalter ist trialEndsAt null (keine Testphase): free, ein Abo gilt trotzdem (Webhooks setzen immer)
    assert.deepEqual(wirksamerPlan({ trialEndsAt: null }, JETZT), { plan: 'free', quelle: 'free' });
    assert.deepEqual(wirksamerPlan({ trialEndsAt: null, abo: abo({ plan: 'plus' }) }, JETZT), { plan: 'plus', quelle: 'abo' });
  } finally {
    if (vorher === undefined) delete process.env.TARIFE_DURCHSETZEN; else process.env.TARIFE_DURCHSETZEN = vorher;
  }
});

test('Upgrade-Links: relativ auf /konto/abo.html mit ?plan=', () => {
  assert.equal(UPGRADE_URL, '/konto/abo.html');
  assert.equal(upgradeUrlFuer('plus'), '/konto/abo.html?plan=plus');
  assert.equal(upgradeUrlFuer('pro'), '/konto/abo.html?plan=pro');
  assert.equal(upgradeUrlFuer(null), '/konto/abo.html');
  assert.equal(upgradeUrlFuer('free'), '/konto/abo.html');
  const env = { TARIFE_DURCHSETZEN: '1' };
  assert.throws(() => pruefeFunktion('free', 'mahnungen', env),
    (err) => err.statusCode === 402 && err.extra.upgradeUrl === '/konto/abo.html?plan=pro');
  // Browser: dieselbe Seite, nur sichere Werte
  assert.equal(ABO_URL, UPGRADE_URL);
  assert.equal(aboUrl('pro'), upgradeUrlFuer('pro'));
  assert.equal(sichereUpgradeUrl('/konto/abo.html?plan=plus'), '/konto/abo.html?plan=plus');
  assert.equal(sichereUpgradeUrl('https://saldwell.com/preise'), 'https://saldwell.com/preise');
  for (const boese of ['javascript:alert(1)', '//evil.example/konto/abo.html', '/konto/abo.html?plan=x', '/konto/abo.html#x', null, 5]) {
    assert.equal(sichereUpgradeUrl(boese), '/konto/abo.html', String(boese));
  }
});

test('pruefeFunktion: 402 mit upgradeUrl für den nötigen Tarif', () => {
  const env = { TARIFE_DURCHSETZEN: '1' };
  assert.throws(() => pruefeFunktion('free', 'angebote', env),
    (err) => err.statusCode === 402 && err.code === 'plan_required' && err.extra.upgradeUrl === '/konto/abo.html?plan=plus');
  assert.doesNotThrow(() => pruefeFunktion('free', 'angebote', {}));
});

test('Hinweis-Mail: DE, EN, TR mit Datum, absolutem Link, Signatur und ohne Gedankenstriche', () => {
  const ende = new Date('2027-01-04T10:00:00Z');
  const de = testphaseEndetMail({ locale: 'de', testEndetAm: ende, appOrigin: 'https://test.saldwell.com/' });
  assert.match(de.subject, /Testphase/);
  assert.match(de.text, /4\. Januar 2027/);
  assert.match(de.text, /https:\/\/test\.saldwell\.com\/konto\/abo\.html/);
  assert.match(de.html, /href="https:\/\/test\.saldwell\.com\/konto\/abo\.html"/);
  assert.match(de.text, /Dein Saldwell-Team/);
  assert.match(de.text, /Saldwell by Surhay\.Design/);
  const en = testphaseEndetMail({ locale: 'en-GB', testEndetAm: ende, appOrigin: 'https://test.saldwell.com' });
  assert.match(en.subject, /trial/);
  assert.match(en.text, /4 January 2027/);
  const tr = testphaseEndetMail({ locale: 'tr', testEndetAm: ende, appOrigin: 'https://test.saldwell.com' });
  assert.match(tr.subject, /deneme/);
  assert.equal(testphaseEndetMail({ locale: 'fr', testEndetAm: ende, appOrigin: 'https://x.example' }).subject, de.subject);
  for (const m of [de, en, tr]) {
    assert.doesNotMatch(m.subject + m.text, /[–—]| - /, 'keine Gedankenstriche');
    assert.doesNotMatch(m.html, /<script/i);
  }
  assert.throws(() => aboLink(null), TypeError);
  assert.throws(() => aboLink('javascript:alert(1)'), TypeError);
  assert.equal(datumText(new Date('2026-12-31T23:30:00Z'), 'de'), '1. Januar 2027', 'Berliner Zeit');
});
