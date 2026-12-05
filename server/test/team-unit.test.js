// Team und Einladungen (Phase G, Teil 2): Vorlagen und reine Prüfungen ohne Datenbank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { einladungsMail, einzeilig, EINLADUNG_GUELTIG_TAGE } from '../team/vorlagen.js';
import { spracheAus, einladungOffen, pruefeGrenze, EINLADUNG_DAUER_MS } from '../team/index.js';
import { PRO_MAX_NUTZER, PRO_MAX_STEUERBERATER } from '../plus/tarif.js';

const LINK = 'https://test.saldwell.com/konto/einladung.html#token=abcDEF_123-xyz';
const GEDANKENSTRICH = /[\u2013\u2014]/u;

test('Einladung in allen Sprachen und Rollen: Betreff, Text, HTML mit Link, Firma und Einladender', () => {
  for (const locale of ['de', 'en', 'tr']) {
    for (const rolle of ['member', 'accountant']) {
      const m = einladungsMail({ locale, link: LINK, firma: 'Muster GmbH', einladender: 'chefin@muster.test', rolle });
      assert.ok(m.subject.includes('Muster GmbH'), `${locale}/${rolle}: Firma im Betreff`);
      assert.ok(m.subject.includes('chefin@muster.test'));
      assert.ok(m.text.includes(LINK));
      assert.ok(m.text.includes('Muster GmbH'));
      assert.ok(m.text.includes(String(EINLADUNG_GUELTIG_TAGE)));
      assert.ok(m.html.includes(`href="${LINK}"`));
      assert.ok(m.html.includes(`lang="${locale}"`));
      for (const teil of [m.subject, m.text, m.html]) assert.doesNotMatch(teil, GEDANKENSTRICH);
    }
  }
});

test('Einladung deutsch in Du-Form, Steuerberatung mit Hinweis auf nur lesen', () => {
  const m = einladungsMail({ link: LINK, firma: 'Muster GmbH', einladender: 'a@b.test', rolle: 'member' });
  assert.equal(m.subject, 'a@b.test lädt dich zu Muster GmbH bei Saldwell ein');
  assert.match(m.text, /hat dich eingeladen/);
  const s = einladungsMail({ locale: 'de-DE', link: LINK, firma: 'X', einladender: 'a@b.test', rolle: 'accountant' });
  assert.match(s.text, /Steuerberatung/);
  assert.match(s.text, /Ändern kannst du nichts/);
  // unbekannte Sprache → Deutsch
  assert.match(einladungsMail({ locale: 'fr', link: LINK, firma: 'X', einladender: 'a', rolle: 'member' }).text, /Hallo/);
});

test('Einladung escaped Firmennamen im HTML und hält den Betreff einzeilig', () => {
  const m = einladungsMail({ link: LINK, firma: '<b>Böse</b>\r\nBcc: x@y.z', einladender: 'a"b@c.test', rolle: 'member' });
  assert.doesNotMatch(m.html, /<b>Böse/);
  assert.match(m.html, /&lt;b&gt;Böse&lt;\/b&gt;/);
  assert.match(m.html, /a&quot;b@c\.test/);
  assert.doesNotMatch(m.subject, /[\r\n]/);
});

test('Einladung lehnt kaputte Links und unbekannte Rollen ab', () => {
  assert.throws(() => einladungsMail({ link: 'javascript:alert(1)', firma: 'X', einladender: 'a', rolle: 'member' }), TypeError);
  assert.throws(() => einladungsMail({ link: LINK, firma: 'X', einladender: 'a', rolle: 'owner' }), TypeError);
});

test('einzeilig entfernt Steuerzeichen, kürzt und hat einen Ersatz', () => {
  assert.equal(einzeilig('a\r\nb\tc'), 'a b c');
  assert.equal(einzeilig('', 10, 'Ersatz'), 'Ersatz');
  assert.equal(einzeilig('x'.repeat(300), 5), 'xxxxx');
});

test('spracheAus: de, en, tr, sonst null', () => {
  assert.equal(spracheAus('EN'), 'en');
  assert.equal(spracheAus('tr-TR'), 'tr');
  assert.equal(spracheAus('fr'), null);
  assert.equal(spracheAus(undefined), null);
});

test('einladungOffen: angenommen, zurückgezogen, abgelaufen zählen nicht', () => {
  const jetzt = new Date('2026-12-04T10:00:00Z');
  const z = { accepted_at: null, revoked_at: null, expires_at: new Date(jetzt.getTime() + EINLADUNG_DAUER_MS) };
  assert.equal(einladungOffen(z, jetzt), true);
  assert.equal(einladungOffen({ ...z, accepted_at: jetzt }, jetzt), false);
  assert.equal(einladungOffen({ ...z, revoked_at: jetzt }, jetzt), false);
  assert.equal(einladungOffen({ ...z, expires_at: jetzt }, jetzt), false);
  assert.equal(einladungOffen(null, jetzt), false);
  assert.equal(EINLADUNG_DAUER_MS, 7 * 24 * 60 * 60 * 1000);
});

test('pruefeGrenze: Nutzer und Steuerberater getrennt, 409 limit_reached', () => {
  assert.doesNotThrow(() => pruefeGrenze('member', PRO_MAX_NUTZER - 1));
  assert.throws(() => pruefeGrenze('member', PRO_MAX_NUTZER), (e) => e.statusCode === 409 && e.code === 'limit_reached');
  assert.doesNotThrow(() => pruefeGrenze('accountant', PRO_MAX_STEUERBERATER - 1));
  assert.throws(() => pruefeGrenze('accountant', PRO_MAX_STEUERBERATER), (e) => e.code === 'limit_reached' && e.extra.rolle === 'accountant');
  try { pruefeGrenze('member', 9); } catch (e) { assert.doesNotMatch(e.message, GEDANKENSTRICH); }
});

test('blockierteFirmen: nur blockierte Firmen aus dem Löschplan', async () => {
  const { blockierteFirmen, alleEntfernenText } = await import('../../konto/js/team-logik.js');
  const plan = { firmen: [
    { id: 'f1', name: 'Alt GmbH', modus: 'blockiert', mitglieder: 2 },
    { id: 'f2', name: 'Solo', modus: 'loeschen', mitglieder: 0 },
    { id: 'f3', modus: 'blockiert', mitglieder: 'x' },
    { modus: 'blockiert', name: 'ohne id' },
  ] };
  assert.deepEqual(blockierteFirmen(plan), [
    { id: 'f1', name: 'Alt GmbH', mitglieder: 2 },
    { id: 'f3', name: 'Firma', mitglieder: 0 },
  ]);
  assert.deepEqual(blockierteFirmen(null), []);
  const t = alleEntfernenText([{ mitglieder: 2 }, { mitglieder: 1 }]);
  assert.match(t, /: 3\./);
  assert.doesNotMatch(t, GEDANKENSTRICH);
});
