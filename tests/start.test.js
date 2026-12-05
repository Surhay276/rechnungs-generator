import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kennzahlen, letzte, istLeer, statusSatz, hatInhalt } from '../web/js/start-logik.js';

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
const HEUTE = '2026-12-05';

test('leerer Start: nur ein leerer Entwurf', () => {
  const list = [leererEntwurf()];
  assert.equal(istLeer(list), true);
  const z = kennzahlen(list, HEUTE);
  assert.deepEqual(z.monat, { anzahl: 0, summe: 0, andere: 0 });
  assert.equal(z.entwuerfe, 0);
  assert.deepEqual(letzte(list, HEUTE), []);
  assert.equal(statusSatz(z, true), 'Schreib deine erste Rechnung in 5 Minuten.');
});

test('Entwürfe mit Inhalt zählen nicht in Summen, erscheinen aber in der Liste', () => {
  const list = [rechnung({ status: 'entwurf', updatedAt: 5 })];
  assert.equal(hatInhalt(list[0]), true);
  assert.equal(istLeer(list), false);
  const z = kennzahlen(list, HEUTE);
  assert.equal(z.monat.anzahl, 0);
  assert.equal(z.faellig.anzahl, 0);
  assert.equal(z.entwuerfe, 1);
  const [row] = letzte(list, HEUTE);
  assert.equal(row.nummer, 'Entwurf');
  assert.equal(row.status, 'entwurf');
  assert.equal(statusSatz(z, false), 'Du hast 1 Entwurf in Arbeit.');
});

test('fällig, überfällig und Monatssumme in Cent', () => {
  const list = [
    rechnung({ number: 'RE-1', date: '2026-12-01' }), // fällig am 15.12.
    rechnung({ number: 'RE-2', date: '2026-11-01' }), // fällig am 15.11. → überfällig
  ];
  const z = kennzahlen(list, HEUTE);
  assert.deepEqual(z.monat, { anzahl: 1, summe: 11900, andere: 0 });
  assert.deepEqual(z.faellig, { anzahl: 1, summe: 11900, andere: 0 });
  assert.deepEqual(z.ueberfaellig, { anzahl: 1, summe: 11900, andere: 0 });
  assert.equal(statusSatz(z, false), 'Du hast 2 offene Rechnungen. Davon ist 1 überfällig.');
  const rows = letzte(list, HEUTE);
  assert.deepEqual(rows.map((r) => r.status).sort(), ['erstellt', 'ueberfaellig']);
});

test('Fälligkeitstag selbst ist noch nicht überfällig', () => {
  const z = kennzahlen([rechnung({ date: '2026-11-21' })], HEUTE); // fällig am 05.12.
  assert.equal(z.faellig.anzahl, 1);
  assert.equal(z.ueberfaellig.anzahl, 0);
});

test('Monatsgrenze: Rechnung vom letzten Tag des Vormonats zählt nicht', () => {
  const z = kennzahlen([rechnung({ date: '2026-11-30' }), rechnung({ date: '2026-12-01' })], HEUTE);
  assert.equal(z.monat.anzahl, 1);
  assert.equal(z.monat.summe, 11900);
  const jan = kennzahlen([rechnung({ date: '2026-12-31' })], '2027-01-01');
  assert.equal(jan.monat.anzahl, 0);
});

test('Storno: stornierte Rechnung und Stornorechnung fließen nicht in Summen', () => {
  const original = rechnung({ number: 'RE-1', date: '2026-11-01', updatedAt: 1 });
  const storno = rechnung({ number: 'RE-2', kind: 'storno', reference: { number: 'RE-1', date: '2026-11-01' }, updatedAt: 2 });
  const z = kennzahlen([original, storno], HEUTE);
  assert.equal(z.monat.anzahl, 0);
  assert.equal(z.faellig.anzahl, 0);
  assert.equal(z.ueberfaellig.anzahl, 0);
  const rows = letzte([original, storno], HEUTE);
  assert.equal(rows[0].betrag, -11900);
  assert.equal(rows[0].status, 'erstellt');
  assert.equal(rows[1].status, 'storniert');
  assert.equal(rows[1].statusText, 'Storniert');
  assert.equal(statusSatz(z, false), 'Keine offenen Rechnungen. Schön.');
});

test('Storno-Entwurf storniert noch nicht', () => {
  const original = rechnung({ number: 'RE-1', date: '2026-11-01' });
  const entwurf = rechnung({ number: 'RE-2', kind: 'storno', status: 'entwurf', reference: { number: 'RE-1' } });
  assert.equal(kennzahlen([original, entwurf], HEUTE).ueberfaellig.anzahl, 1);
});

test('andere Währung: mitgezählt, aber nicht summiert', () => {
  const z = kennzahlen([rechnung(), rechnung({ currency: 'USD' })], HEUTE);
  assert.deepEqual(z.monat, { anzahl: 2, summe: 11900, andere: 1 });
  assert.equal(z.faellig.anzahl, 2);
  assert.equal(z.faellig.summe, 11900);
});

test('letzte: höchstens fünf, neueste zuerst', () => {
  const list = Array.from({ length: 7 }, (_, i) => rechnung({ id: `r${i}`, number: `RE-${i}`, updatedAt: i }));
  const rows = letzte(list, HEUTE);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => r.id), ['r6', 'r5', 'r4', 'r3', 'r2']);
});

test('Kleinunternehmer-Einstellung gilt für die Summe', () => {
  const z = kennzahlen([rechnung({ status: 'erstellt' })], HEUTE, { kleinunternehmer: true });
  assert.equal(z.monat.summe, 10000);
});
