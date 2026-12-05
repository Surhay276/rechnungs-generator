// Steuernummer beim Tippen gliedern (shared/steuernummer.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gliedereSteuernummer, musterAusPlz, beispielSteuernummer, markeNachGliedern, istUstIdEingabe, MUSTER } from '../shared/steuernummer.js';
import { isValidTaxNumber } from '../shared/checks.js';

test('Gliederung nach Bundesland aus der PLZ', () => {
  assert.equal(gliedereSteuernummer('1234567890', '10827'), '12/345/67890', 'Berlin');
  assert.equal(gliedereSteuernummer('12345678901', '80331'), '123/456/78901', 'Bayern');
  assert.equal(gliedereSteuernummer('12345678901', '50667'), '123/4567/8901', 'Nordrhein-Westfalen');
  assert.equal(gliedereSteuernummer('1234567890', '70173'), '12345/67890', 'Baden-Württemberg');
  assert.equal(gliedereSteuernummer('12345678901', '60311'), '123/456/78901', 'Hessen');
  assert.equal(gliedereSteuernummer('1234567890', '20095'), '12/345/67890', 'Hamburg');
  assert.equal(musterAusPlz(''), null);
  assert.equal(musterAusPlz('1234'), null);
  assert.equal(musterAusPlz('01067'), MUSTER.dreiDreiFuenf, 'Sachsen');
});

test('beim Tippen: Schrägstrich erst mit der nächsten Ziffer, vorhandene Zeichen werden ersetzt', () => {
  assert.equal(gliedereSteuernummer('12', '10827'), '12');
  assert.equal(gliedereSteuernummer('123', '10827'), '12/3');
  assert.equal(gliedereSteuernummer('12/34567', '10827'), '12/345/67');
  assert.equal(gliedereSteuernummer('12 345 67890', '28195'), '12/345/67890', 'Leerzeichen aus dem Bescheid (Bremen)');
  assert.equal(gliedereSteuernummer('', '10827'), '');
});

test('ohne PLZ oder bei falscher PLZ entscheidet die Länge, 13 Ziffern bleiben ungegliedert', () => {
  assert.equal(gliedereSteuernummer('1234567890'), '12/345/67890');
  assert.equal(gliedereSteuernummer('12324234342'), '123/242/34342', 'Bild von Surhay: 11 Ziffern');
  assert.equal(gliedereSteuernummer('12345678901', '10827'), '123/456/78901', 'Berlin-PLZ, aber 11 Ziffern');
  assert.equal(gliedereSteuernummer('12345678901', '70173'), '123/456/78901', 'BW-PLZ, aber 11 Ziffern');
  assert.equal(gliedereSteuernummer('1121081508150'), '1121081508150', 'ELSTER-Form');
  assert.equal(gliedereSteuernummer('11210815081501234'), '1121081508150', 'höchstens 13 Ziffern');
});

test('USt-IdNr. bleibt unberührt', () => {
  assert.equal(istUstIdEingabe('DE123456789'), true);
  assert.equal(istUstIdEingabe(' de 123'), true);
  assert.equal(gliedereSteuernummer('DE123456789', '10827'), 'DE123456789');
  assert.equal(istUstIdEingabe('12/345'), false);
});

test('gegliederte Nummern sind gültig, Beispiel und Schreibmarke passen', () => {
  for (const plz of ['10827', '80331', '50667', '70173', '']) {
    const b = beispielSteuernummer(plz);
    assert.ok(isValidTaxNumber(b), `${plz}: ${b}`);
  }
  assert.equal(beispielSteuernummer('80331'), '123/456/78901');
  assert.equal(beispielSteuernummer(''), '12/345/67890');
  assert.equal(markeNachGliedern('12/3', 3), 4);
  assert.equal(markeNachGliedern('12/345/67890', 2), 2);
  assert.equal(markeNachGliedern('12/345', 0), 0);
});
