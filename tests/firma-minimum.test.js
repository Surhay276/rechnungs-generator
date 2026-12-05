import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fehlendeMindestangaben, mindestangabenVollstaendig, MINDESTFELDER, hatFirmenname,
  teileSteuerkennung, angezeigteSteuerkennung, wendeSteuerkennungAn, firmaAusEingaben, steuerfeldTexte,
} from '../shared/firma-minimum.js';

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

test('hatFirmenname: nur mit Namen, Leerzeichen zählen nicht', () => {
  assert.equal(hatFirmenname(gueltig), true);
  assert.equal(hatFirmenname({ company: { name: '  ' } }), false);
  assert.equal(hatFirmenname(null), false);
});

test('teileSteuerkennung: USt-IdNr. oder Steuernummer', () => {
  assert.deepEqual(teileSteuerkennung('DE136695976'), { feld: 'vatId', wert: 'DE136695976' });
  assert.deepEqual(teileSteuerkennung(' de 136 695 976 '), { feld: 'vatId', wert: 'DE136695976' });
  assert.deepEqual(teileSteuerkennung('DE 136.695-976'), { feld: 'vatId', wert: 'DE136695976' });
  assert.deepEqual(teileSteuerkennung('ATU12345678'), { feld: 'vatId', wert: 'ATU12345678' }, 'Österreich: Buchstabe vor den Ziffern');
  assert.deepEqual(teileSteuerkennung('12/345/67890'), { feld: 'taxId', wert: '12/345/67890' });
  assert.deepEqual(teileSteuerkennung(' 2893081508152 '), { feld: 'taxId', wert: '2893081508152' });
  assert.deepEqual(teileSteuerkennung(''), { feld: null, wert: '' });
  assert.deepEqual(teileSteuerkennung(undefined), { feld: null, wert: '' });
});

test('angezeigteSteuerkennung bevorzugt die Steuernummer', () => {
  assert.deepEqual(angezeigteSteuerkennung({ taxId: ' 1 ', vatId: 'DE1' }), { feld: 'taxId', wert: '1' });
  assert.deepEqual(angezeigteSteuerkennung({ vatId: 'DE1' }), { feld: 'vatId', wert: 'DE1' });
  assert.deepEqual(angezeigteSteuerkennung({}), { feld: null, wert: '' });
  assert.deepEqual(angezeigteSteuerkennung(null), { feld: null, wert: '' });
});

test('wendeSteuerkennungAn: ersetzt nur das angezeigte Feld', () => {
  const alt = { taxId: '12/345/67890', vatId: 'DE136695976' };
  assert.deepEqual(wendeSteuerkennungAn(alt, '13/345/67890'), { taxId: '13/345/67890', vatId: 'DE136695976' });
  assert.deepEqual(wendeSteuerkennungAn(alt, 'DE811907980'), { taxId: '', vatId: 'DE811907980' });
  assert.deepEqual(wendeSteuerkennungAn(alt, ''), { taxId: '', vatId: 'DE136695976' });
  assert.deepEqual(wendeSteuerkennungAn(alt, 'DE811907980', null), { taxId: '12/345/67890', vatId: 'DE811907980' });
  assert.deepEqual(alt, { taxId: '12/345/67890', vatId: 'DE136695976' }, 'Eingabe bleibt unverändert');
});

test('firmaAusEingaben ersetzt nur das angezeigte Steuerfeld', () => {
  const alt = { ...gueltig.company, name: 'Max Muster', vatId: 'DE136695976' };
  const neu = firmaAusEingaben(alt, { name: ' Neu ', steuer: 'DE811907980' }, 'taxId');
  assert.equal(neu.name, 'Neu');
  assert.equal(neu.taxId, '');
  assert.equal(neu.vatId, 'DE811907980');
  assert.equal(alt.name, 'Max Muster'); // Eingabe bleibt unverändert
  const leer = firmaAusEingaben(alt, { steuer: '' }, 'taxId');
  assert.equal(leer.taxId, '');
  assert.equal(leer.vatId, 'DE136695976');
  assert.equal(firmaAusEingaben({}, { steuer: '12/345/67890' }, null).taxId, '12/345/67890');
});

test('firmaAusEingaben: Kontaktdaten und IBAN getrimmt, fehlende Schlüssel bleiben', () => {
  const neu = firmaAusEingaben({ name: 'A', email: 'alt@a.de' }, { email: ' neu@a.de ', iban: ' DE89370400440532013000 ' });
  assert.deepEqual(neu, { name: 'A', email: 'neu@a.de', iban: 'DE89370400440532013000' });
});

test('steuerfeldTexte: Kleinunternehmer nur Steuernummer, sonst eine von beiden', () => {
  assert.deepEqual({ ...steuerfeldTexte(true) }, {
    label: 'Steuernummer', platzhalter: '12/345/67890', hinweis: 'Steht auf dem Brief vom Finanzamt.', fehlt: 'Bitte deine Steuernummer angeben.',
  });
  assert.deepEqual({ ...steuerfeldTexte(false) }, {
    label: 'Steuernummer oder USt-IdNr.', platzhalter: '12/345/67890', hinweis: 'Eine von beiden reicht.', fehlt: 'Bitte Steuernummer oder USt-IdNr. angeben.',
  });
  assert.ok(Object.isFrozen(steuerfeldTexte(true)) && Object.isFrozen(steuerfeldTexte(false)));
  // Keine Gedankenstriche in Nutzertexten
  for (const t of [steuerfeldTexte(true), steuerfeldTexte(false)]) for (const v of Object.values(t)) assert.doesNotMatch(v, /[\u2013\u2014]/);
});

test('fehlende Steuerkennung: Meldung passt zum Steuerstatus und zu steuerfeldTexte', () => {
  const ohne = { company: { ...gueltig.company, taxId: '' } };
  const meldung = (s) => fehlendeMindestangaben(s).find((f) => f.field === 'company.taxId')?.message;
  assert.equal(meldung(ohne), steuerfeldTexte(false).fehlt);
  assert.equal(meldung({ ...ohne, kleinunternehmer: true }), steuerfeldTexte(true).fehlt);
});

test('Kleinunternehmer mit USt-IdNr. statt Steuernummer: weiter gültig', () => {
  const s = { kleinunternehmer: true, company: { ...gueltig.company, taxId: '', vatId: 'DE123456789' } };
  assert.equal(teileSteuerkennung('DE 123 456 789').feld, 'vatId');
  assert.ok(!fehlendeMindestangaben(s).some((f) => f.field === 'company.taxId'));
});
