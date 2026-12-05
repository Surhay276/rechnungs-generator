import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hatEingaben, frageNoetig, ohneEntwurf } from '../web/js/entwurf-frage-logik.js';

const VORGABEN = { defaults: { intro: 'Hallo,', note: 'Danke.', paymentDays: 14 } };

// So sieht eine frisch angelegte Rechnung aus (wie store.newInvoice)
const frisch = (over = {}) => ({
  id: over.id ?? 'neu',
  number: 'RE-2026-001',
  kind: 'invoice',
  status: 'entwurf',
  date: '2026-12-05',
  paymentDays: 14,
  dueDate: '',
  serviceMode: 'same',
  serviceFrom: '',
  serviceTo: '',
  currency: 'EUR',
  fxRate: '',
  pricesGross: false,
  customer: { id: null, name: '', street: '', zip: '', city: '', country: 'DE', email: '', phone: '', vatId: '', reference: '', isPublic: false },
  items: [{ description: '', details: '', quantity: '1', unit: 'H87', unitPrice: '', taxType: 'S19', discount: null }],
  discount: { type: 'amount', value: '' },
  exemptionReason: '',
  skonto: { enabled: false, percent: '2', days: 7 },
  giroCode: false,
  prepayments: [],
  retentionNotice: false,
  intro: 'Hallo,',
  note: 'Danke.',
  updatedAt: 1,
  ...over,
});
const mitKunde = (felder) => frisch({ customer: { ...frisch().customer, ...felder } });
const mitLeistung = (felder) => frisch({ items: [{ ...frisch().items[0], ...felder }] });

test('hatEingaben: frische Rechnung ist leer, auch mit anderem Datum und anderer Nummer', () => {
  assert.equal(hatEingaben(frisch(), VORGABEN), false);
  assert.equal(hatEingaben(frisch({ date: '2026-11-30', number: 'RE-9' }), VORGABEN), false);
  assert.equal(hatEingaben(null, VORGABEN), false);
});

test('hatEingaben: Kunde gewählt oder eingetragen', () => {
  assert.equal(hatEingaben(mitKunde({ name: 'Muster GmbH' }), VORGABEN), true);
  assert.equal(hatEingaben(mitKunde({ id: 'k1' }), VORGABEN), true);
  assert.equal(hatEingaben(mitKunde({ city: 'Köln' }), VORGABEN), true);
  assert.equal(hatEingaben(mitKunde({ country: 'AT' }), VORGABEN), true);
  assert.equal(hatEingaben(mitKunde({ name: '   ' }), VORGABEN), false, 'nur Leerzeichen');
});

test('hatEingaben: Leistung mit Titel, Preis oder geänderter Menge', () => {
  assert.equal(hatEingaben(mitLeistung({ description: 'Beratung' }), VORGABEN), true);
  assert.equal(hatEingaben(mitLeistung({ unitPrice: '80' }), VORGABEN), true);
  assert.equal(hatEingaben(mitLeistung({ quantity: '3' }), VORGABEN), true);
  assert.equal(hatEingaben(mitLeistung({ unit: 'HUR' }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ items: [frisch().items[0], frisch().items[0]] }), VORGABEN), true, 'zweite Leistung');
});

test('hatEingaben: sonstige umgestellte Felder', () => {
  assert.equal(hatEingaben(frisch({ discount: { type: 'percent', value: '5' } }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ skonto: { enabled: true, percent: '2', days: 7 } }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ giroCode: true }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ currency: 'USD' }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ serviceMode: 'range', serviceFrom: '2026-12-01' }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ paymentDays: 30 }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ intro: 'Liebe Anna,' }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ note: '' }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ pricesGross: true }), VORGABEN), true);
  assert.equal(hatEingaben(frisch({ pricesGross: true }), { defaults: { ...VORGABEN.defaults, pricesGross: true } }), false);
});

test('frageNoetig: nur bei offenen Entwürfen mit Eingaben', () => {
  assert.equal(frageNoetig(mitKunde({ name: 'Muster GmbH' }), VORGABEN), true);
  assert.equal(frageNoetig(frisch(), VORGABEN), false, 'leerer Entwurf');
  assert.equal(frageNoetig({ ...mitKunde({ name: 'Muster GmbH' }), status: 'erstellt' }, VORGABEN), false, 'abgeschlossen');
  assert.equal(frageNoetig({ ...mitKunde({ name: 'Muster GmbH' }), kind: 'storno' }, VORGABEN), true, 'Storno-Entwurf');
  assert.equal(frageNoetig(undefined, VORGABEN), false);
});

test('ohneEntwurf: löscht den Entwurf und öffnet einen leeren', () => {
  const alt = { ...mitKunde({ name: 'A' }), id: 'a', status: 'erstellt' };
  const entwurf = { ...mitKunde({ name: 'B' }), id: 'b' };
  const store = { settings: {}, customers: [], invoices: [alt, entwurf], currentId: 'b' };
  let angelegt = 0;
  const { store: neu, verworfen } = ohneEntwurf(store, 'b', () => { angelegt += 1; return frisch({ id: 'c' }); });
  assert.equal(verworfen, true);
  assert.deepEqual(neu.invoices.map((i) => i.id), ['a', 'c']);
  assert.equal(neu.currentId, 'c');
  assert.equal(angelegt, 1);
  assert.deepEqual(store.invoices.map((i) => i.id), ['a', 'b'], 'Eingabe bleibt unverändert');
});

test('ohneEntwurf: nimmt einen vorhandenen leeren Entwurf', () => {
  const store = { invoices: [frisch({ id: 'leer' }), { ...mitKunde({ name: 'B' }), id: 'b' }], currentId: 'b' };
  const { store: neu } = ohneEntwurf(store, 'b', () => assert.fail('kein neuer Entwurf nötig'));
  assert.deepEqual(neu.invoices.map((i) => i.id), ['leer']);
  assert.equal(neu.currentId, 'leer');
});

test('ohneEntwurf: abgeschlossene Rechnungen bleiben immer', () => {
  const store = { invoices: [{ ...mitKunde({ name: 'A' }), id: 'a', status: 'erstellt' }], currentId: 'a' };
  const ergebnis = ohneEntwurf(store, 'a', frisch);
  assert.equal(ergebnis.verworfen, false);
  assert.equal(ergebnis.store, store);
  assert.equal(ohneEntwurf(store, 'gibt-es-nicht', frisch).verworfen, false);
});
