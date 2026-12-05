// Steuernummer beim Tippen gliedern (konto/js/steuernummer-maske.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatiereSteuernummer, landAusPlz, siehtAusWieSteuernummer } from '../konto/js/steuernummer-maske.js';
import { isValidTaxNumber } from '../shared/checks.js';

test('PLZ ergibt das Bundesland', () => {
  assert.equal(landAusPlz('10115'), 'BE');
  assert.equal(landAusPlz('70173'), 'BW');
  assert.equal(landAusPlz('80331'), 'BY');
  assert.equal(landAusPlz('50667'), 'NW');
  assert.equal(landAusPlz('55116'), 'RP');
  assert.equal(landAusPlz('20095'), 'HH');
  assert.equal(landAusPlz('1011'), null);
  assert.equal(landAusPlz(''), null);
});

test('Format je Bundesland, beim Tippen schrittweise', () => {
  assert.equal(formatiereSteuernummer('2181508150', 'BE'), '21/815/08150');
  assert.equal(formatiereSteuernummer('9381508152', 'BW'), '93815/08152');
  assert.equal(formatiereSteuernummer('18181508155', 'BY'), '181/815/08155');
  assert.equal(formatiereSteuernummer('13381508159', 'NW'), '133/8150/8159');
  assert.equal(formatiereSteuernummer('2281508154', 'RP'), '22/815/0815/4');
  // Schrittweise: Strich erst, wenn die nächste Gruppe beginnt
  assert.equal(formatiereSteuernummer('21', 'BE'), '21');
  assert.equal(formatiereSteuernummer('218', 'BE'), '21/8');
  assert.equal(formatiereSteuernummer('181', 'BY'), '181');
  assert.equal(formatiereSteuernummer('1818', 'BY'), '181/8');
});

test('Ohne PLZ: 10 Ziffern 2/3/5, 11 Ziffern 3/3/5, 13 ohne Trennzeichen', () => {
  assert.equal(formatiereSteuernummer('1234567890'), '12/345/67890');
  assert.equal(formatiereSteuernummer('12345678901'), '123/456/78901');
  assert.equal(formatiereSteuernummer('2893081508152'), '2893081508152');
  assert.equal(formatiereSteuernummer('12/345/67890'), '12/345/67890');
  assert.equal(formatiereSteuernummer('12 345 67890'), '12/345/67890');
});

test('Ergebnis besteht die Prüfung der App', () => {
  for (const [z, land] of [['2181508150', 'BE'], ['9381508152', 'BW'], ['13381508159', 'NW'], ['2281508154', 'RP'], ['2893081508152', null]]) {
    assert.ok(isValidTaxNumber(formatiereSteuernummer(z, land)), z);
  }
});

test('USt-IdNr. wird nicht angefasst', () => {
  assert.equal(siehtAusWieSteuernummer('DE123456789'), false);
  assert.equal(siehtAusWieSteuernummer('12/345'), true);
  assert.equal(siehtAusWieSteuernummer(''), false);
});
