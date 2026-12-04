// Unit-Tests des Nummernkreises (ohne Datenbank): serieAus und nummerAus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serieAus, nummerAus } from '../archiv/nummernkreis.js';
import { DEFAULT_NUMBER_FORMAT } from '../../shared/numbering.js';

const STD = DEFAULT_NUMBER_FORMAT;

test('Standardformat RE-{JJJJ}-{NR}', () => {
  assert.deepEqual(serieAus('RE-2026-0001', STD, '2026-03-15'), { serie: 'RE-2026-{NR}', seq: 1 });
  assert.deepEqual(serieAus('RE-2026-0042', STD, '2026-12-31'), { serie: 'RE-2026-{NR}', seq: 42 });
  // ohne Format: Standard
  assert.deepEqual(serieAus('RE-2026-0007', undefined, '2026-01-01'), { serie: 'RE-2026-{NR}', seq: 7 });
  assert.deepEqual(serieAus('RE-2026-0007', null, '2026-01-01'), { serie: 'RE-2026-{NR}', seq: 7 });
});

test('Jahreswechsel ergibt eine neue Serie', () => {
  assert.equal(serieAus('RE-2027-0001', STD, '2027-01-02').serie, 'RE-2027-{NR}');
  // Nummer aus einem anderen Jahr als das Rechnungsdatum passt nicht zur Serie
  assert.equal(serieAus('RE-2026-0005', STD, '2027-01-02'), null);
});

test('Monatsformate', () => {
  const f = { pattern: '{JJJJ}{MM}-{NR}', digits: 3 };
  assert.deepEqual(serieAus('202603-001', f, '2026-03-01'), { serie: '202603-{NR}', seq: 1 });
  assert.equal(serieAus('202603-001', f, '2026-04-01'), null);
  const g = { pattern: 'R/{JJJJ}/{MM}/{NR}', digits: 2 };
  assert.deepEqual(serieAus('R/2026/11/17', g, '2026-11-30'), { serie: 'R/2026/11/{NR}', seq: 17 });
});

test('Zweistelliges Jahr {JJ}', () => {
  const f = { pattern: 'A{JJ}-{NR}', digits: 5 };
  assert.deepEqual(serieAus('A26-00012', f, '2026-06-01'), { serie: 'A26-{NR}', seq: 12 });
  assert.equal(serieAus('A25-00012', f, '2026-06-01'), null);
});

test('Format ohne Datum: eine Serie für immer', () => {
  const f = { pattern: 'INV{NR}', digits: 6 };
  assert.deepEqual(serieAus('INV000123', f, '2026-06-01'), { serie: 'INV{NR}', seq: 123 });
  assert.deepEqual(serieAus('INV000124', f, undefined), { serie: 'INV{NR}', seq: 124 });
});

test('Ungültige Muster fallen aufs Standardformat zurück', () => {
  for (const pattern of ['RE-{JJJJ}', 'RE-{NR}-{NR}', 'RE {NR}', 'RE-{XX}-{NR}', 'X'.repeat(40) + '{NR}', 42]) {
    assert.deepEqual(serieAus('RE-2026-0003', { pattern, digits: 4 }, '2026-02-02'), { serie: 'RE-2026-{NR}', seq: 3 }, String(pattern));
  }
});

test('Nummern, die nicht zum Muster passen, ergeben null', () => {
  assert.equal(serieAus('IMPORT-77', STD, '2026-01-01'), null);
  assert.equal(serieAus('RE-2026-', STD, '2026-01-01'), null);
  assert.equal(serieAus('RE-2026-12a', STD, '2026-01-01'), null);
  assert.equal(serieAus('', STD, '2026-01-01'), null);
  assert.equal(serieAus(null, STD, '2026-01-01'), null);
  assert.equal(serieAus('RE-2026-0000', STD, '2026-01-01'), null, 'laufende Nummer 0 gibt es nicht');
  assert.equal(serieAus('RE-2026-99999999999', STD, '2026-01-01'), null, 'größer als INT UNSIGNED');
  // Muster mit Jahr, aber kein Datum
  assert.equal(serieAus('RE-2026-0001', STD, undefined), null);
  assert.equal(serieAus('RE-2026-0001', STD, 'kaputt'), null);
});

test('RE-2026-9999 und RE-2026-10000 numerisch', () => {
  assert.equal(serieAus('RE-2026-9999', STD, '2026-01-01').seq, 9999);
  assert.equal(serieAus('RE-2026-10000', STD, '2026-01-01').seq, 10000);
  assert.equal(serieAus('RE-2026-1', STD, '2026-01-01').seq, 1, 'ohne führende Nullen');
});

test('Groß-/Kleinschreibung und Leerzeichen wie sameNumber', () => {
  assert.deepEqual(serieAus('re-2026-0001 ', STD, '2026-01-01'), { serie: 'RE-2026-{NR}', seq: 1 });
  assert.deepEqual(serieAus('  Re-2026-0002', STD, '2026-01-01'), { serie: 'RE-2026-{NR}', seq: 2 });
  // Muster in Kleinbuchstaben: Serie trotzdem in Großbuchstaben
  assert.deepEqual(serieAus('re-2026-0003', { pattern: 're-{JJJJ}-{NR}', digits: 4 }, '2026-01-01'), { serie: 'RE-2026-{NR}', seq: 3 });
  assert.deepEqual(serieAus('RE-2026-0003', { pattern: 're-{JJJJ}-{NR}', digits: 4 }, '2026-01-01'), { serie: 'RE-2026-{NR}', seq: 3 });
  // Leerzeichen innerhalb der Nummer zählen weiter
  assert.equal(serieAus('RE-2026- 0001', STD, '2026-01-01'), null);
});

test('nummerAus setzt die laufende Nummer mit Stellen ein', () => {
  assert.equal(nummerAus('RE-2026-{NR}', 7, 4), 'RE-2026-0007');
  assert.equal(nummerAus('RE-2026-{NR}', 12345, 4), 'RE-2026-12345');
  assert.equal(nummerAus('A{NR}B', 3, 1), 'A3B');
});
