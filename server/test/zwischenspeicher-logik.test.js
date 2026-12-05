// Tests für den Lese-Zwischenspeicher im Konto: reine Logik (konto/js/zwischenspeicher-logik.js)
// und das Leeren in konto/js/api.js bei schreibenden Anfragen und 401.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import * as Z from '../../konto/js/zwischenspeicher-logik.js';

/** Ablage wie sessionStorage, auf einer Map. */
function ablage(maxZeichen = Infinity) {
  const m = new Map();
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      if (String(v).length > maxZeichen) throw new Error('QuotaExceededError');
      m.set(k, String(v));
    },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
    _map: m,
  };
}

const ICH = { user: { id: 'u1', email: 'a@b.de', emailVerified: true }, company: { id: 7, name: 'Muster GmbH', role: 'owner' } };

test('Kontext: Nutzer, Firma und Rolle; ohne Nutzer oder Firma null', () => {
  assert.equal(Z.kontextAus(ICH), 'u1:7:owner');
  assert.equal(Z.kontextAus({ ...ICH, company: { ...ICH.company, role: 'accountant' } }), 'u1:7:accountant');
  assert.notEqual(Z.kontextAus(ICH), Z.kontextAus({ ...ICH, company: { ...ICH.company, id: 8 } }));
  assert.equal(Z.kontextAus({ user: { id: 'u1' } }), null);
  assert.equal(Z.kontextAus({ company: { id: 1 } }), null);
  assert.equal(Z.kontextAus(null), null);
  // Doppelpunkte im Wert können keine fremden Schlüssel bilden
  assert.equal(Z.kontextAus({ user: { id: 'a:b' }, company: { id: 1, role: 'owner' } }), 'a%3Ab:1:owner');
});

test('Schlüssel enthält Kontext und Pfad; ohne Kontext keiner', () => {
  assert.equal(Z.schluessel('u1:7:owner', '/api/kunden'), 'saldwell:zw:v1:d:u1:7:owner:/api/kunden');
  assert.equal(Z.schluessel(null, '/api/kunden'), null);
  assert.ok(Z.schluessel('u1:7:owner', '/api/kunden').startsWith(Z.PRAEFIX));
  assert.ok(Z.ICH_SCHLUESSEL.startsWith(Z.PRAEFIX));
});

test('nur ausgewählte Lese-Pfade; schreibende Methoden', () => {
  for (const p of ['/api/konto/ich', '/api/dashboard', '/api/nutzung', '/api/zahlstatus', '/api/kunden']) assert.ok(Z.istCachePfad(p), p);
  for (const p of ['/api/firma', '/api/kunden/1', '/api/zahlstatus?x=1', '/api/archiv']) assert.ok(!Z.istCachePfad(p), p);
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE', 'post']) assert.ok(Z.istSchreibend(m), m);
  for (const m of ['GET', 'HEAD', 'get', undefined]) assert.ok(!Z.istSchreibend(m), String(m));
});

test('Bereiche fürs Vorladen', () => {
  assert.deepEqual(Z.pfadeFuerBereich('rechnungen'), ['/api/zahlstatus']);
  assert.deepEqual(Z.pfadeFuerBereich('kunden'), ['/api/kunden']);
  assert.deepEqual(Z.pfadeFuerBereich('uebersicht'), ['/api/dashboard']);
  assert.deepEqual(Z.pfadeFuerBereich('archiv'), []);
  assert.deepEqual(Z.pfadeFuerBereich('constructor'), []);
  for (const b of ['uebersicht', 'rechnungen', 'kunden']) for (const p of Z.pfadeFuerBereich(b)) assert.ok(Z.istCachePfad(p));
});

test('schreiben und lesen, Ablauf nach Höchstalter', () => {
  const a = ablage();
  const k = Z.schluessel('u1:7:owner', '/api/kunden');
  assert.equal(Z.lies(a, k, 1000), null);
  assert.ok(Z.schreibe(a, k, { kunden: [1, 2] }, 1000));
  assert.deepEqual(Z.lies(a, k, 1000 + 60_000), { daten: { kunden: [1, 2] }, zeit: 1000 });
  assert.ok(Z.lies(a, k, 1000 + Z.HOECHSTALTER_MS));
  // Abgelaufen: weg und entfernt
  assert.equal(Z.lies(a, k, 1001 + Z.HOECHSTALTER_MS), null);
  assert.equal(a.getItem(k), null);
  // Zeit aus der Zukunft (Uhr verstellt): nicht vertrauen
  Z.schreibe(a, k, { x: 1 }, 5000);
  assert.equal(Z.lies(a, k, 4000), null);
  // null ist eine gültige Antwort, undefined nicht
  assert.ok(Z.schreibe(a, k, null, 1));
  assert.deepEqual(Z.lies(a, k, 2), { daten: null, zeit: 1 });
  assert.equal(Z.schreibe(a, k, undefined, 1), false);
});

test('kaputte Einträge werden entfernt', () => {
  const a = ablage();
  const k = Z.schluessel('u1:7:owner', '/api/dashboard');
  a.setItem(k, '{kaputt');
  assert.equal(Z.lies(a, k, 1), null);
  assert.equal(a.getItem(k), null);
  a.setItem(k, JSON.stringify({ zeit: 1 }));
  assert.equal(Z.lies(a, k, 2), null);
  assert.equal(Z.lies(null, k, 2), null);
});

test('Frische fürs Vorladen', () => {
  assert.ok(Z.istFrisch({ zeit: 1000 }, 1000 + Z.VORLADEN_FRISCH_MS - 1));
  assert.ok(!Z.istFrisch({ zeit: 1000 }, 1000 + Z.VORLADEN_FRISCH_MS));
  assert.ok(!Z.istFrisch(null, 1000));
});

test('Größe begrenzt: zu große Antworten werden nicht gespeichert, alter Eintrag fliegt raus', () => {
  const a = ablage();
  const k = Z.schluessel('u1:7:owner', '/api/zahlstatus');
  assert.ok(Z.schreibe(a, k, { klein: true }, 1));
  const gross = { text: 'x'.repeat(Z.MAX_ZEICHEN) };
  assert.equal(Z.schreibe(a, k, gross, 2), false);
  assert.equal(a.getItem(k), null);
  // Ablage voll (QuotaExceeded): kein Fehler, nichts gespeichert
  const voll = ablage(10);
  assert.equal(Z.schreibe(voll, k, { a: 1 }, 1), false);
  assert.equal(voll.length, 0);
  // Nicht serialisierbar
  assert.equal(Z.schreibe(a, k, { n: 1n }, 1), false);
});

test('Leeren: alles oder nur ein Kontext; fremde Schlüssel bleiben', () => {
  const a = ablage();
  a.setItem('konto:email', 'a@b.de');
  Z.schreibe(a, Z.ICH_SCHLUESSEL, ICH, 1);
  Z.schreibe(a, Z.schluessel('u1:7:owner', '/api/kunden'), [], 1);
  Z.schreibe(a, Z.schluessel('u1:8:accountant', '/api/kunden'), [], 1);
  Z.leereKontext(a, 'u1:7:owner');
  assert.equal(a.getItem(Z.schluessel('u1:7:owner', '/api/kunden')), null);
  assert.ok(a.getItem(Z.schluessel('u1:8:accountant', '/api/kunden')));
  assert.ok(a.getItem(Z.ICH_SCHLUESSEL));
  Z.leereAlle(a);
  assert.deepEqual([...a._map.keys()], ['konto:email']);
  Z.leereAlle(null);
});

test('Vergleich frisch gegen gespeichert', () => {
  assert.ok(Z.gleich({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
  assert.ok(!Z.gleich({ a: 1 }, { a: 2 }));
  assert.ok(!Z.gleich({ n: 1n }, { n: 1n }));
});

test('api.js leert den Zwischenspeicher bei schreibenden Anfragen und 401, nicht bei GET', async () => {
  const a = ablage();
  const altSpeicher = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const altFetch = globalThis.fetch;
  Object.defineProperty(globalThis, 'sessionStorage', { value: a, configurable: true, writable: true });
  let status = 200;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status });
  try {
    const { api, cacheStand } = await import('../../konto/js/api.js');
    const fuelle = () => { Z.schreibe(a, Z.ICH_SCHLUESSEL, ICH, Date.now()); a.setItem('fremd', '1'); };
    fuelle();
    const stand = cacheStand();
    await api('GET', '/api/kunden');
    assert.ok(a.getItem(Z.ICH_SCHLUESSEL), 'GET lässt stehen');
    assert.equal(cacheStand(), stand);
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      fuelle();
      await api(m, '/api/kunden/1', {});
      assert.equal(a.getItem(Z.ICH_SCHLUESSEL), null, m);
      assert.equal(a.getItem('fremd'), '1');
    }
    assert.ok(cacheStand() > stand);
    fuelle();
    status = 401;
    await assert.rejects(api('GET', '/api/dashboard'), (e) => e.status === 401);
    assert.equal(a.getItem(Z.ICH_SCHLUESSEL), null, '401 leert');
    // Auch wenn die schreibende Anfrage scheitert (Netz): leer
    fuelle();
    globalThis.fetch = async () => { throw new TypeError('offline'); };
    await assert.rejects(api('PUT', '/api/firmen/aktiv', { id: 1 }), (e) => e.code === 'network');
    assert.equal(a.getItem(Z.ICH_SCHLUESSEL), null);
  } finally {
    globalThis.fetch = altFetch;
    if (altSpeicher) Object.defineProperty(globalThis, 'sessionStorage', altSpeicher);
    else delete globalThis.sessionStorage;
  }
});

test('Datenschutz und Regeln: nur sessionStorage, kein DOM in der Logik, keine Gedankenstriche', () => {
  const lies = (n) => readFileSync(join(REPO_ROOT, 'konto', 'js', n), 'utf8');
  for (const n of ['zwischenspeicher-logik.js', 'zwischenspeicher.js']) {
    const js = lies(n);
    assert.doesNotMatch(js, /localStorage/, `${n}: kein localStorage`);
    assert.doesNotMatch(js, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/, n);
    assert.doesNotMatch(js, /[–—]/, `${n}: Gedankenstrich`);
    assert.doesNotMatch(js, /\bfetch\(/, `${n}: Netz nur über api.js`);
  }
  assert.doesNotMatch(lies('zwischenspeicher-logik.js'), /\b(?:document|window)\b/);
  // Die drei Seiten lesen ihre Listen über den Zwischenspeicher
  assert.match(lies('uebersicht.js'), /ladeMitCache\(DASHBOARD/);
  assert.match(lies('rechnungen.js'), /ladeMitCache\(PFADE\.zahlstatus/);
  assert.match(lies('kunden.js'), /ladeMitCache\(ROUTEN\.kunden/);
});
