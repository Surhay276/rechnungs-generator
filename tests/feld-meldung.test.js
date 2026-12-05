import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zeigeFeldMeldung, pruefeLaufend } from '../web/js/feld-meldung.js';

/** Kleinste Nachbildung von Eingabefeld, Feldhülle (.wk-feld) und Hinweis (#<id>-fehler). */
function feld(wert = '') {
  const klassen = new Set();
  const attribute = new Map();
  const hoerer = {};
  const huelle = { classList: { toggle: (k, an) => (an ? klassen.add(k) : klassen.delete(k)), contains: (k) => klassen.has(k) } };
  const input = {
    id: 'x', value: wert,
    setAttribute: (k, v) => attribute.set(k, v), removeAttribute: (k) => attribute.delete(k), hasAttribute: (k) => attribute.has(k),
    closest: () => huelle,
    addEventListener: (art, fn) => { hoerer[art] = fn; },
  };
  const hinweis = { textContent: '', hidden: true };
  globalThis.document = { getElementById: (id) => (id === 'x-fehler' ? hinweis : null) };
  return { input, hinweis, klassen, attribute, hoerer };
}

test('zeigeFeldMeldung: Fehler mit aria-invalid, sonst Haken nur berührt und gefüllt', () => {
  const f = feld('abc');
  zeigeFeldMeldung(f.input, 'Falsch', true);
  assert.deepEqual([f.hinweis.textContent, f.hinweis.hidden, f.attribute.get('aria-invalid'), f.klassen.has('is-valid')], ['Falsch', false, 'true', false]);
  zeigeFeldMeldung(f.input, undefined, true);
  assert.deepEqual([f.hinweis.textContent, f.hinweis.hidden, f.attribute.has('aria-invalid'), f.klassen.has('is-valid')], ['', true, false, true]);
  zeigeFeldMeldung(f.input, undefined, false);
  assert.equal(f.klassen.has('is-valid'), false);
  f.input.value = '  ';
  zeigeFeldMeldung(f.input, undefined, true);
  assert.equal(f.klassen.has('is-valid'), false, 'leeres Feld bekommt keinen Haken');
});

test('pruefeLaufend: Tippen prüft erst nach einer Meldung oder einem Haken', () => {
  const f = feld('a');
  let verlassen = 0;
  let geprueft = 0;
  pruefeLaufend(f.input, { beimVerlassen: () => { verlassen += 1; }, pruefen: () => { geprueft += 1; } });
  f.hoerer.input();
  assert.equal(geprueft, 0);
  f.hoerer.blur();
  assert.equal(verlassen, 1);
  f.attribute.set('aria-invalid', 'true');
  f.hoerer.input();
  f.attribute.delete('aria-invalid');
  f.klassen.add('is-valid');
  f.hoerer.input();
  assert.equal(geprueft, 2);
  delete globalThis.document;
});

test('pruefeLaufend: Verlassen per Klick prüft erst nach dem Loslassen (Knopf springt nicht weg)', async () => {
  const f = feld('');
  const doc = {};
  globalThis.document = Object.assign(globalThis.document, {
    addEventListener: (art, fn) => { doc[art] = fn; },
  });
  let verlassen = 0;
  pruefeLaufend(f.input, { beimVerlassen: () => { verlassen += 1; }, pruefen: () => {} });
  doc.pointerdown();
  f.hoerer.blur();
  assert.equal(verlassen, 0, 'während der Taste gedrückt ist, noch nicht');
  doc.pointerup();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(verlassen, 1);
  f.hoerer.blur();
  assert.equal(verlassen, 2, 'per Tastatur sofort');
  delete globalThis.document;
});
