// Umzug über der Tarifgrenze und doppelte Rechnungsnummern (C4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frei, ohneDoppelteNummern } from '../import/index.js';
import { erinnerungVorschlagen } from '../dashboard/kern.js';

test('frei: Platz bis zur Grenze, nie negativ', () => {
  assert.equal(frei({ grenze: 10, anzahl: 3 }), 7);
  assert.equal(frei({ grenze: 10, anzahl: 12 }), 0);
});

test('ohneDoppelteNummern: abgeschlossene Rechnungen mit vergebener Nummer fallen heraus', () => {
  const r = [
    { id: 'a', status: 'erstellt', number: 'RE-1' },
    { id: 'b', status: 'erstellt', number: ' RE-2 ' },
    { id: 'c', status: 'erstellt', number: 'RE-3' },
    { id: 'd', status: 'erstellt', number: 'RE-3' }, // doppelt in der Sicherung selbst
    { id: 'e', status: 'entwurf', number: 'RE-1' }, // Entwürfe bekommen ihre Nummer erst beim Abschluss
    { id: 'f', status: 'erstellt' },
  ];
  const { behalten, doppelt } = ohneDoppelteNummern(r, ['RE-2']);
  assert.deepEqual(behalten.map((x) => x.id), ['a', 'c', 'e', 'f']);
  assert.deepEqual(doppelt.map((x) => x.id), ['b', 'd']);
});

test('erinnerungVorschlagen: nur mit überfälliger, versendeter Rechnung und ausgeschalteten Erinnerungen', () => {
  const status = new Map([['r1', { z: { sent_at: '2026-11-01' }, e: { zahlstatus: 'ueberfaellig' } }]]);
  assert.equal(erinnerungVorschlagen(status, { plan: 'plus', plusSettings: null }), true);
  assert.equal(erinnerungVorschlagen(status, { plan: 'plus', plusSettings: { erinnerungen: { aktiv: true } } }), false);
  const nichtGesendet = new Map([['r1', { z: { sent_at: null }, e: { zahlstatus: 'ueberfaellig' } }]]);
  assert.equal(erinnerungVorschlagen(nichtGesendet, { plan: 'plus' }), false);
  assert.equal(erinnerungVorschlagen(new Map(), { plan: 'plus' }), false);
});
