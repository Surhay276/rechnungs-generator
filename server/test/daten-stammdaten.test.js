// Stammdaten der Firma (Name, Anschrift, Steuernummer, IBAN, Kleinunternehmer): nur der Inhaber ändert sie.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stammdatenGeaendert } from '../daten/stammdaten.js';

const basis = {
  company: { name: 'Muster GmbH', street: 'Weg 1', zip: '10115', city: 'Berlin', taxId: '12/345/67890', iban: 'DE89370400440532013000', logo: 'asset:abc' },
  kleinunternehmer: false,
  numberFormat: { pattern: 'RE-{YYYY}-{NNNN}', digits: 4 },
  design: { color: '#0f766e' },
};

test('gleiche Stammdaten: Reihenfolge, leere Felder und Logo zählen nicht', () => {
  const andersSortiert = { design: { color: '#111111' }, numberFormat: { pattern: 'R-{NNNN}' }, kleinunternehmer: false,
    company: { iban: 'DE89370400440532013000', taxId: '12/345/67890', city: 'Berlin', zip: '10115', street: 'Weg 1', name: 'Muster GmbH', vatId: '', phone: null, logo: 'data:image/png;base64,AAAA' } };
  assert.equal(stammdatenGeaendert(basis, andersSortiert), false);
  assert.equal(stammdatenGeaendert({ ...basis, kleinunternehmer: undefined }, basis), false);
});

test('geänderte Stammdaten werden erkannt', () => {
  for (const [k, v] of [['name', 'Andere GmbH'], ['iban', 'DE02120300000000202051'], ['taxId', '99/999/99999'], ['vatId', 'DE123456789']]) {
    assert.equal(stammdatenGeaendert(basis, { ...basis, company: { ...basis.company, [k]: v } }), true, k);
  }
  assert.equal(stammdatenGeaendert(basis, { ...basis, kleinunternehmer: true }), true);
  assert.equal(stammdatenGeaendert(basis, { ...basis, company: undefined }), true);
});
