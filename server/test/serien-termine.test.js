// Unit-Tests für die Termine und Vorlagen der wiederkehrenden Rechnungen (ohne Datenbank).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  plusMonate, naechsterTermin, verschiebeDatum, monatsAbstand, platzhalter, rechnungAusVorlage, schrittMonate, META,
} from '../serien/termine.js';
import { vorlageAus } from '../serien/index.js';

test('Monatsende: 31.01. + 1 Monat = 28.02., danach wieder am 31.', () => {
  let d = '2027-01-31';
  const folge = [];
  for (let i = 0; i < 3; i++) { d = naechsterTermin(d, { intervall: 'monat', wunschtag: 31 }); folge.push(d); }
  assert.deepEqual(folge, ['2027-02-28', '2027-03-31', '2027-04-30']);
  assert.equal(plusMonate('2028-01-31', 1, 31), '2028-02-29'); // Schaltjahr
  assert.equal(plusMonate('2026-12-15', 1), '2027-01-15');
  assert.equal(plusMonate('2026-11-30', 3, 30), '2027-02-28');
});

test('Schritte für Quartal, Jahr und Anzahl', () => {
  assert.equal(schrittMonate('monat', 1), 1);
  assert.equal(schrittMonate('quartal', 1), 3);
  assert.equal(schrittMonate('jahr', 2), 24);
  assert.equal(schrittMonate('monat', 6), 6);
  assert.equal(naechsterTermin('2026-11-30', { intervall: 'quartal', wunschtag: 30 }), '2027-02-28');
  assert.equal(naechsterTermin('2027-02-28', { intervall: 'quartal', wunschtag: 30 }), '2027-05-30');
  assert.equal(naechsterTermin('2024-02-29', { intervall: 'jahr', wunschtag: 29 }), '2025-02-28');
});

test('verschiebeDatum hält das Monatsende, monatsAbstand zählt Monate', () => {
  assert.equal(verschiebeDatum('2026-11-30', 1), '2026-12-31');
  assert.equal(verschiebeDatum('2026-11-01', 1), '2026-12-01');
  assert.equal(verschiebeDatum('2026-11-15', 3), '2027-02-15');
  assert.equal(verschiebeDatum('2026-12-31', 2), '2027-02-28');
  assert.equal(monatsAbstand('2026-11-30', '2027-01-01'), 2);
  assert.equal(monatsAbstand('2027-01-01', '2026-12-31'), -1);
});

test('Platzhalter', () => {
  assert.equal(platzhalter('Wartung {monat} {jahr} ({zeitraum}) {MONAT}', { monat: 'März', jahr: '2027', zeitraum: 'März 2027' }),
    'Wartung März 2027 (März 2027) März');
  assert.equal(platzhalter(undefined, {}), undefined);
});

test('Rechnung aus Vorlage: Datum, Leistungszeitraum, Platzhalter, ohne Meta', () => {
  const vorlage = vorlageAus({
    id: 'alt', number: 'RE-2026-0001', status: 'erstellt', snapshot: { company: {} }, lockedAt: 1,
    date: '2026-11-30', serviceMode: 'period', serviceFrom: '2026-11-01', serviceTo: '2026-11-30',
    paymentDays: 14, intro: 'Abrechnung {zeitraum}',
    items: [{ description: 'Hosting {monat} {jahr}', details: '{zeitraum}', quantity: '1', unitPrice: '10', taxType: 'S19' }],
  }, 31);
  assert.equal(vorlage[META].tag, 31);
  assert.equal(vorlage.status, 'entwurf');
  assert.equal(vorlage.snapshot, undefined);
  const inv = rechnungAusVorlage(vorlage, { termin: '2027-01-31', intervall: 'monat', clientId: 'neu', nummer: 'RE-2027-0001', jetztMs: 5 });
  assert.equal(inv.id, 'neu');
  assert.equal(inv.number, 'RE-2027-0001');
  assert.equal(inv.date, '2027-01-31');
  assert.equal(inv.status, 'entwurf');
  assert.equal(inv.serviceFrom, '2027-01-01');
  assert.equal(inv.serviceTo, '2027-01-31');
  assert.equal(inv.items[0].description, 'Hosting Januar 2027');
  assert.equal(inv.items[0].details, '01.01.2027 bis 31.01.2027');
  assert.equal(inv.intro, 'Abrechnung 01.01.2027 bis 31.01.2027');
  assert.equal(inv[META], undefined);
  assert.equal(inv.updatedAt, 5);
});

test('Rechnung aus Vorlage ohne Leistungszeitraum: Zeitraum aus dem Intervall', () => {
  const inv = rechnungAusVorlage({ serviceMode: 'same', items: [{ description: 'Pflege {zeitraum}' }] },
    { termin: '2027-04-01', intervall: 'quartal', clientId: 'x', nummer: 'n' });
  assert.equal(inv.items[0].description, 'Pflege April 2027 bis Juni 2027');
  const m = rechnungAusVorlage({ items: [{ description: '{zeitraum}' }] }, { termin: '2027-12-05', intervall: 'monat', clientId: 'x', nummer: 'n' });
  assert.equal(m.items[0].description, 'Dezember 2027');
});

test('rechnungAusVorlage: nachgeholter Termin wird nicht rückdatiert', () => {
  const inv = rechnungAusVorlage({ items: [{ description: 'Pflege {monat}' }] },
    { termin: '2027-02-28', intervall: 'monat', clientId: 'x', nummer: 'n', ausgestellt: '2027-04-02' });
  assert.equal(inv.date, '2027-04-02');
  assert.equal(inv.items[0].description, 'Pflege Februar');
  assert.equal(rechnungAusVorlage({}, { termin: '2027-05-01', intervall: 'monat', clientId: 'x', nummer: 'n', ausgestellt: '2027-04-02' }).date, '2027-05-01');
});
