// Gemeinsame Bausteine zum Hochladen (konto/js/cloud-upload.js): Speicher, Fehlerarten, Senden und Merken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  leseStore, schreibeJson, leseGemerkt, schreibeGemerkt, fehlerArt, mitVersion,
  sendeEinstellungen, sendeKunde, sendeRechnung, merkeGrenze,
} from '../../konto/js/cloud-upload.js';
import { STORE_KEY, CLOUD_KEY, leererZustand } from '../../konto/js/sync-logik.js';

function speicher(start = {}) {
  const m = new Map(Object.entries(start));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, map: m };
}
const gesperrt = { getItem: () => { throw new Error('gesperrt'); }, setItem: () => { throw new Error('voll'); } };
const fehler = (status, code) => Object.assign(new Error(code), { status, code });

/** Fake-API: merkt Aufrufe und gibt die hinterlegte Antwort zurück. */
function fakeApi(antwort) {
  const aufrufe = [];
  const api = async (methode, pfad, body) => { aufrufe.push({ methode, pfad, body }); return antwort; };
  return { api, aufrufe };
}

test('leseStore: nur ein gültiger Stand der Gratis-App, Text zum Vergleich', () => {
  const text = JSON.stringify({ settings: {}, invoices: [] });
  assert.deepEqual(leseStore(speicher({ [STORE_KEY]: text })), { text, store: { settings: {}, invoices: [] } });
  for (const kaputt of ['{kaputt', 'null', '{"settings":"x","invoices":[]}', '{"settings":{}}']) {
    assert.deepEqual(leseStore(speicher({ [STORE_KEY]: kaputt })), { text: null, store: null }, kaputt);
  }
  assert.deepEqual(leseStore(speicher()), { text: null, store: null });
  assert.deepEqual(leseStore(gesperrt), { text: null, store: null });
});

test('gemerkter Stand: gehört genau einer Person, Fehler beim Speicher abgefangen', () => {
  const s = speicher();
  const g = leseGemerkt(s, 'u1');
  assert.deepEqual(g, leererZustand('u1'));
  g.kunden.k1 = { v: 1, h: 'x' };
  assert.equal(schreibeGemerkt(s, g), true);
  assert.deepEqual(leseGemerkt(s, 'u1').kunden.k1, { v: 1, h: 'x' });
  assert.deepEqual(leseGemerkt(s, 'u2'), leererZustand('u2'), 'fremder Stand gilt nicht');
  assert.deepEqual(leseGemerkt(gesperrt, 'u1'), leererZustand('u1'));
  assert.equal(schreibeJson(gesperrt, CLOUD_KEY, g), false);
});

test('fehlerArt: Drosselung, abgemeldet, vorübergehend, schon vorhanden, Grenze, Ablehnung', () => {
  assert.equal(fehlerArt(fehler(429, 'rate_limited')), 'drossel');
  assert.equal(fehlerArt(fehler(401, 'unauthorized')), 'abgemeldet');
  assert.equal(fehlerArt(fehler(403, 'read_only')), 'nurLesen', 'Steuerberater: nur lesen, nicht abgemeldet');
  assert.equal(fehlerArt(fehler(403, 'email_unverified')), 'gesperrt');
  assert.equal(fehlerArt(fehler(403, 'csrf')), 'gesperrt');
  assert.equal(fehlerArt(fehler(0, 'network')), 'voruebergehend');
  assert.equal(fehlerArt(fehler(503, 'down')), 'voruebergehend');
  assert.equal(fehlerArt(new Error('ohne Status')), 'voruebergehend');
  assert.equal(fehlerArt(fehler(409, 'conflict')), 'vorhanden');
  assert.equal(fehlerArt(fehler(409, 'locked')), 'vorhanden');
  assert.equal(fehlerArt(fehler(409, 'number_taken')), 'abgelehnt');
  assert.equal(fehlerArt(fehler(402, 'free_limit')), 'grenze');
  assert.equal(fehlerArt(fehler(400, 'invalid_request')), 'abgelehnt');
});

test('mitVersion: Version nur, wenn bekannt', () => {
  assert.deepEqual(mitVersion({ data: { a: 1 }, version: null }), { data: { a: 1 } });
  assert.deepEqual(mitVersion({ data: { a: 1 }, version: 0 }), { data: { a: 1 }, version: 0 });
});

test('sendeRechnung und sendeKunde: PUT mit kodierter ID, Stand aus der Antwort gemerkt', async () => {
  const g = leererZustand('u1');
  const { api, aufrufe } = fakeApi({ version: 4, status: 'erstellt' });
  await sendeRechnung(api, g, { id: 'a/b', data: { status: 'entwurf' }, hash: 'h1', version: 3 });
  assert.deepEqual(aufrufe[0], { methode: 'PUT', pfad: '/api/rechnungen/a%2Fb', body: { data: { status: 'entwurf' }, version: 3 } });
  assert.deepEqual(g.rechnungen['a/b'], { v: 4, h: 'h1', status: 'erstellt' });
  await sendeKunde(api, g, { id: 'k1', data: { name: 'A' }, hash: 'h2', version: null });
  assert.deepEqual(aufrufe[1], { methode: 'PUT', pfad: '/api/kunden/k1', body: { data: { name: 'A' } } });
  assert.deepEqual(g.kunden.k1, { v: 4, h: 'h2' });
});

test('senden ohne Version in der Antwort: eins höher als vorher, neu angelegt 1', async () => {
  const g = leererZustand('u1');
  const { api } = fakeApi({});
  await sendeRechnung(api, g, { id: 'r1', data: { status: 'entwurf' }, hash: 'h', version: null });
  assert.deepEqual(g.rechnungen.r1, { v: 1, h: 'h', status: 'entwurf' });
  await sendeKunde(api, g, { id: 'k1', data: {}, hash: 'h', version: 2 });
  assert.equal(g.kunden.k1.v, 3);
  assert.equal(await sendeEinstellungen(api, g, { settings: {}, hash: 'e', version: null }), 1);
  assert.deepEqual(g.einstellungen, { v: 1, h: 'e' });
});

test('sendeEinstellungen: Version 0 für neue Konten, neue Version aus der Antwort', async () => {
  const g = leererZustand('u1');
  const { api, aufrufe } = fakeApi({ settingsVersion: 7 });
  assert.equal(await sendeEinstellungen(api, g, { settings: { company: {} }, hash: 'e' }), 7);
  assert.deepEqual(aufrufe[0].body, { settings: { company: {} }, version: 0 });
  assert.deepEqual(g.einstellungen, { v: 7, h: 'e' });
});

test('Fehler beim Senden gehen an den Aufrufer, nichts gemerkt', async () => {
  const g = leererZustand('u1');
  const api = async () => { throw fehler(402, 'free_limit'); };
  await assert.rejects(sendeRechnung(api, g, { id: 'r1', data: {}, hash: 'h' }), (e) => e.code === 'free_limit');
  await assert.rejects(sendeKunde(api, g, { id: 'k1', data: {}, hash: 'h' }));
  await assert.rejects(sendeEinstellungen(api, g, { settings: {}, hash: 'h' }));
  assert.deepEqual(g, leererZustand('u1'));
});

test('merkeGrenze: Rechnung bleibt für den nächsten Versuch vorgemerkt, Hinweis nur einmal', () => {
  const g = leererZustand('u1');
  g.rechnungen.r1 = { v: 2, h: 'alt', status: 'entwurf' };
  assert.equal(merkeGrenze(g, { id: 'r1', hash: 'neu' }), true);
  assert.deepEqual(g.rechnungen.r1, { v: 2, h: 'neu', status: 'entwurf', limit: true });
  assert.equal(merkeGrenze(g, { id: 'r1', hash: 'neu' }), false);
  assert.equal(merkeGrenze(g, { id: 'r2', hash: 'x' }), true);
  assert.deepEqual(g.rechnungen.r2, { v: null, h: 'x', limit: true });
  assert.deepEqual(g.hinweis, { r1: true, r2: true });
});
