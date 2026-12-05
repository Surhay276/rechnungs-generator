// Herkunft von der Umzugsseite merken (konto/js/umzug-herkunft.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kommtAusUmzug, umzugErledigt, VON_KEY, MERKER_KEY, UMZUG_ZIEL } from '../../konto/js/umzug-herkunft.js';

function speicher(werte = {}) {
  const m = new Map(Object.entries(werte));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('kommtAusUmzug: ohne Hinweis false', () => {
  assert.equal(kommtAusUmzug(speicher(), speicher()), false);
  assert.equal(kommtAusUmzug(speicher({ [VON_KEY]: 'anderes' }), speicher()), false);
});

test('kommtAusUmzug: aus der Sitzung, danach gemerkt im localStorage', () => {
  const lokal = speicher();
  assert.equal(kommtAusUmzug(speicher({ [VON_KEY]: 'umzug' }), lokal), true);
  assert.equal(lokal.getItem(MERKER_KEY), '1');
  // Neuer Tab ohne sessionStorage: der Merker reicht
  assert.equal(kommtAusUmzug(speicher(), lokal), true);
});

test('umzugErledigt: Hinweis verschwindet', () => {
  const sitzung = speicher({ [VON_KEY]: 'umzug' });
  const lokal = speicher({ [MERKER_KEY]: '1' });
  umzugErledigt(sitzung, lokal);
  assert.equal(kommtAusUmzug(sitzung, lokal), false);
});

test('Speicher, der wirft, bricht nichts', () => {
  const kaputt = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  assert.equal(kommtAusUmzug(kaputt, kaputt), false);
  assert.doesNotThrow(() => umzugErledigt(kaputt, kaputt));
  assert.equal(kommtAusUmzug(null, null), false);
});

test('UMZUG_ZIEL: Karte in den Einstellungen', () => {
  assert.equal(UMZUG_ZIEL, '/konto/einstellungen.html#umzug-karte');
});
