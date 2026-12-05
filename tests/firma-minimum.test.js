import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fehlendeMindestangaben, mindestangabenVollstaendig, MINDESTFELDER } from '../shared/firma-minimum.js';

const gueltig = { company: { name: 'Max Muster', street: 'Hauptstraße 5', zip: '10115', city: 'Berlin', country: 'DE', taxId: '12/345/67890' } };

test('leere Einstellungen: Name, Anschrift und Steuernummer fehlen', () => {
  assert.deepEqual(fehlendeMindestangaben({}).map((f) => f.field),
    ['company.name', 'company.street', 'company.zip', 'company.city', 'company.taxId']);
});

test('vollständige Mindestangaben', () => {
  assert.equal(mindestangabenVollstaendig(gueltig), true);
});

test('USt-IdNr. statt Steuernummer reicht', () => {
  const s = { company: { ...gueltig.company, taxId: '', vatId: 'DE136695976' } };
  assert.deepEqual(fehlendeMindestangaben(s), []);
});

test('ungültige Steuernummer wird gemeldet', () => {
  const s = { company: { ...gueltig.company, taxId: '123' } };
  assert.deepEqual(fehlendeMindestangaben(s).map((f) => f.field), ['company.taxId']);
});

test('IBAN, Telefon und E-Mail gehören nicht zum Minimum', () => {
  for (const f of ['company.iban', 'company.phone', 'company.email']) assert.equal(MINDESTFELDER.includes(f), false);
});
