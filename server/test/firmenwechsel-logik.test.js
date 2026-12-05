// Firmenwechsel: Editor-Stand der alten Firma nicht in die neue mitnehmen (konto/js/firmenwechsel-logik.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIRMEN_SCHLUESSEL, ungesichertVorWechsel, raeumeFirmaAuf, ungesichertText,
} from '../../konto/js/firmenwechsel-logik.js';
import { STORE_KEY, CLOUD_KEY } from '../../konto/js/sync-logik.js';
import { REGISTER_KEY } from '../../konto/js/angebote-editor.js';

function speicher(werte = {}) {
  const m = new Map(Object.entries(werte));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    keys: () => [...m.keys()],
  };
}

test('FIRMEN_SCHLUESSEL: Editor-Speicher, Abgleichstand und Angebots-Register', () => {
  assert.deepEqual([...FIRMEN_SCHLUESSEL], [STORE_KEY, CLOUD_KEY, REGISTER_KEY]);
  assert.ok(Object.isFrozen(FIRMEN_SCHLUESSEL));
});

test('ungesichertVorWechsel: ohne Editor-Speicher gibt es nichts zu verlieren', () => {
  assert.equal(ungesichertVorWechsel(speicher(), 'u1'), 0);
  assert.equal(ungesichertVorWechsel(speicher({ [STORE_KEY]: 'kaputt{' }), 'u1'), 0);
});

test('raeumeFirmaAuf: entfernt nur die Firmen-Schlüssel, Fehler des Speichers sind egal', () => {
  const s = speicher({ [STORE_KEY]: '{}', [CLOUD_KEY]: '{}', [REGISTER_KEY]: '{}', 'saldwell:sprache': 'en' });
  raeumeFirmaAuf(s);
  assert.deepEqual(s.keys(), ['saldwell:sprache']);
  assert.doesNotThrow(() => raeumeFirmaAuf({ removeItem() { throw new Error('voll'); } }));
  assert.doesNotThrow(() => raeumeFirmaAuf(null));
});

test('ungesichertText: nennt die Zahl und den Weg, ohne Gedankenstriche', () => {
  const t = ungesichertText(3);
  assert.match(t, /: 3\./);
  assert.match(t, /Cloud: gespeichert/);
  assert.doesNotMatch(t, /[–—]/u);
});

test('ungesichertVorWechsel: Kunde und Einstellungen, die die Cloud nicht kennt, zählen', () => {
  const store = { settings: { company: { name: 'Alt GmbH' } }, invoices: [], customers: [{ id: 'k1', name: 'Kunde' }] };
  const n = ungesichertVorWechsel(speicher({ [STORE_KEY]: JSON.stringify(store) }), 'u1');
  assert.ok(n >= 1, `erwartet mindestens 1, war ${n}`);
});
