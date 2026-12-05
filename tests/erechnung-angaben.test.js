import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fehlendeEAngaben, eAngabenFehler, E_FELDER } from '../web/js/erechnung-angaben.js';
import { validateXRechnungFields } from '../shared/validate.js';
import { sampleSettings, sampleInvoice } from '../shared/samples.mjs';

const ctx = { today: '2026-11-27' };

const fehler = (field) => ({ field, message: 'x', level: 'error' });

test('fehlendeEAngaben: nur E-Mail, Telefon, IBAN der Firma, feste Reihenfolge', () => {
  assert.deepEqual(fehlendeEAngaben([fehler('company.iban'), fehler('company.email')]), ['company.email', 'company.iban']);
  assert.deepEqual(E_FELDER.map((f) => f.feld), ['company.email', 'company.phone', 'company.iban']);
});

test('fehlendeEAngaben: andere Firmenfehler → leer (dann wie bisher über die Einstellungen)', () => {
  assert.deepEqual(fehlendeEAngaben([fehler('company.email'), fehler('company.name')]), []);
});

test('fehlendeEAngaben: Fehler beim Kunden oder in der Rechnung stören nicht, Warnungen zählen nicht', () => {
  assert.deepEqual(fehlendeEAngaben([fehler('customer.email'), fehler('items'), fehler('company.phone')]), ['company.phone']);
  assert.deepEqual(fehlendeEAngaben([{ field: 'company.email', message: 'x', level: 'warning' }]), []);
  assert.deepEqual(fehlendeEAngaben([]), []);
});

test('fehlendeEAngaben: Beispiel ohne E-Mail, Telefon und IBAN', () => {
  const s = sampleSettings();
  s.company = { ...s.company, email: '', phone: '', iban: '' };
  assert.deepEqual(fehlendeEAngaben(validateXRechnungFields(sampleInvoice(), s, ctx)), ['company.email', 'company.phone', 'company.iban']);
});

test('eAngabenFehler: gleiche Meldungen wie beim Export, gültige Eingaben ohne Fehler', () => {
  const s = sampleSettings();
  s.company = { ...s.company, email: '', phone: '', iban: '' };
  const inv = sampleInvoice();
  const leer = eAngabenFehler(inv, s, ctx, { 'company.email': '', 'company.phone': ' ', 'company.iban': '' });
  assert.equal(leer.get('company.email'), 'Für die E-Rechnung wird deine E-Mail-Adresse benötigt.');
  assert.equal(leer.get('company.phone'), 'Für die E-Rechnung wird deine Telefonnummer benötigt.');
  assert.equal(leer.get('company.iban'), 'Für die E-Rechnung wird eine gültige IBAN benötigt.');
  const falsch = eAngabenFehler(inv, s, ctx, { 'company.email': 'name@', 'company.phone': '12', 'company.iban': 'DE00 1234' });
  assert.equal(falsch.get('company.email'), 'Diese E-Mail-Adresse ist ungültig, z. B. „name@firma.de“.');
  assert.equal(falsch.get('company.phone'), 'Bitte eine gültige Telefonnummer angeben (mindestens 6 Ziffern).');
  assert.equal(falsch.get('company.iban'), 'Diese IBAN ist ungültig. Bitte prüfen.');
  const gut = eAngabenFehler(inv, s, ctx, { 'company.email': ' info@firma.de ', 'company.phone': '030 1234567', 'company.iban': sampleSettings().company.iban });
  assert.equal(gut.size, 0);
  assert.equal(s.company.email, '', 'Einstellungen bleiben unverändert');
});

test('eAngabenFehler: meldet nur die übergebenen Felder', () => {
  const s = sampleSettings();
  s.company = { ...s.company, email: '', phone: '' };
  assert.deepEqual([...eAngabenFehler(sampleInvoice(), s, ctx, { 'company.phone': '' }).keys()], ['company.phone']);
});
