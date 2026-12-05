// Verlauf des E-Rechnungs-Lesers im sessionStorage (js/reader/history.js). Aufruf: node --test tools/tests/reader-history.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toEntry, loadHistory, saveHistory, HISTORY_KEY, MAX_HISTORY } from '../../js/reader/history.js';

function speicher() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}

test('toEntry: nur Name, Art und Ergebnis, keine Rechnungsinhalte', () => {
  const ok = toEntry({ ok: true, fileName: 'RE-1.xml', source: 'xml', invoice: { number: 'RE-1', seller: { name: 'Geheim GmbH' } }, xmlText: '<Invoice/>', result: { summary: { status: 'warning' } } });
  assert.deepEqual(ok, { name: 'RE-1.xml', kind: 'xml', status: 'warning' });
  assert.deepEqual(toEntry({ ok: false, fileName: 'kaputt.PDF', error: { code: 'pdf-broken' } }), { name: 'kaputt.PDF', kind: 'pdf', status: 'error' });
  assert.deepEqual(toEntry({ ok: false, fileName: 'notiz.txt' }), { name: 'notiz.txt', kind: '', status: 'error' });
});

test('speichern und laden, neueste zuerst, höchstens MAX_HISTORY', () => {
  const s = speicher();
  const viele = Array.from({ length: MAX_HISTORY + 5 }, (_, i) => ({ name: `f${i}.xml`, kind: 'xml', status: 'ok', extra: 'weg' }));
  saveHistory(s, viele);
  const roh = JSON.parse(s.getItem(HISTORY_KEY));
  assert.equal(roh.length, MAX_HISTORY);
  assert.deepEqual(Object.keys(roh[0]).sort(), ['kind', 'name', 'status']);
  assert.deepEqual(loadHistory(s)[0], { name: 'f0.xml', kind: 'xml', status: 'ok' });
  saveHistory(s, []);
  assert.equal(s.getItem(HISTORY_KEY), null);
});

test('kaputter oder fremder Inhalt wird verworfen, gesperrter Speicher wirft nicht', () => {
  const s = speicher();
  s.setItem(HISTORY_KEY, '{kaputt');
  assert.deepEqual(loadHistory(s), []);
  s.setItem(HISTORY_KEY, JSON.stringify([{ name: 'a.xml', kind: 'xml', status: 'ok' }, { name: 1 }, { name: 'b', kind: 'exe', status: 'ok' }, { name: 'c', status: 'boom' }]));
  assert.deepEqual(loadHistory(s), [{ name: 'a.xml', kind: 'xml', status: 'ok' }]);
  const gesperrt = { getItem() { throw new Error('nein'); }, setItem() { throw new Error('nein'); }, removeItem() { throw new Error('nein'); } };
  assert.deepEqual(loadHistory(gesperrt), []);
  assert.doesNotThrow(() => saveHistory(gesperrt, [{ name: 'a', kind: '', status: 'ok' }]));
  assert.deepEqual(loadHistory(null), []);
});
