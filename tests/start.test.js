import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { hatInhalt, neuerWeg, ohneNeu, leererEntwurf as istFrisch } from '../web/js/start-logik.js';

// Rechnung mit einer Leistung: 1 × 100,00 € netto, 19 % → 119,00 €
const rechnung = (over = {}) => ({
  id: over.id ?? `r-${Math.random().toString(36).slice(2, 8)}`,
  number: 'RE-1',
  kind: 'invoice',
  status: 'erstellt',
  date: '2026-12-03',
  paymentDays: 14,
  dueDate: '',
  currency: 'EUR',
  pricesGross: false,
  customer: { name: 'Kunde GmbH' },
  items: [{ description: 'Arbeit', quantity: '1', unit: 'H87', unitPrice: '100', taxType: 'S19', discount: null }],
  discount: { type: 'amount', value: '' },
  prepayments: [],
  updatedAt: 1,
  ...over,
});
const leererEntwurf = () => rechnung({ status: 'entwurf', customer: { name: '' }, items: [{ description: '', unitPrice: '', quantity: '1', taxType: 'S19' }] });

test('hatInhalt: Kunde oder Leistung zählt, leerer Entwurf nicht', () => {
  assert.equal(hatInhalt(leererEntwurf()), false);
  assert.equal(hatInhalt(rechnung()), true);
  assert.equal(hatInhalt({ ...leererEntwurf(), items: [{ description: 'Arbeit' }] }), true);
  assert.equal(hatInhalt(null), false);
});

test('neuerWeg: nur rechnung, angebot und serie', () => {
  assert.equal(neuerWeg('?neu=rechnung'), 'rechnung');
  assert.equal(neuerWeg('?neu=angebot'), 'angebot');
  assert.equal(neuerWeg('neu=Serie'), 'serie');
  assert.equal(neuerWeg('?x=1&neu=%20rechnung%20'), 'rechnung');
  for (const s of ['', '?', '?neu=', '?neu=storno', '?rechnung=abc', null, undefined]) assert.equal(neuerWeg(s), null, String(s));
});

test('ohneNeu: entfernt nur ?neu=, Rest und Anker bleiben', () => {
  assert.equal(ohneNeu('/', '?neu=rechnung'), '/');
  assert.equal(ohneNeu('/app/', '?neu=angebot&x=1', '#oben'), '/app/?x=1#oben');
  assert.equal(ohneNeu('/', ''), '/');
});

test('leererEntwurf: nur ein leerer, offener Rechnungsentwurf wird wiederverwendet', () => {
  assert.equal(istFrisch(leererEntwurf()), true);
  assert.equal(istFrisch(rechnung({ status: 'entwurf' })), false, 'mit Inhalt');
  assert.equal(istFrisch(rechnung()), false, 'abgeschlossen');
  assert.equal(istFrisch({ ...leererEntwurf(), kind: 'storno' }), false, 'Storno-Entwurf');
  assert.equal(istFrisch(null), false);
});

test('Nur mit Konto: keine Gast-Startseite, Zurück führt immer zur Übersicht /konto/, Editor öffnet direkt', async () => {
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<section id="start"|id="start-erste"|id="willkommen"|id="profil"|id="settings"/);
  assert.doesNotMatch(html, /in diesem Browser|Ohne Konto/);
  assert.match(html, /id="open-start"[^>]*aria-label="Zurück zur Übersicht"/);
  const start = await readFile(new URL('../web/js/start.js', import.meta.url), 'utf8');
  assert.match(start, /const UEBERSICHT = '\/konto\/';/);
  assert.match(start, /\$\('#open-start'\)\.addEventListener\('click', \(\) => location\.assign\(UEBERSICHT\)\);/);
  assert.doesNotMatch(start, /view-start|angemeldet|gast/i);
  const boot = await readFile(new URL('../web/js/boot.js', import.meta.url), 'utf8');
  assert.doesNotMatch(boot, /view-start|start-laedt|wk-vorab/);
});
