// Reine Logik der Serien-Seite: Vorlagen aus Rechnungen, beendete Serien, Jetzt erstellen ersetzt den Termin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { vorlagenAus, filterVorlagen, istBeendet, ersetztTermin } from '../../konto/js/serien-logik.js';

test('vorlagenAus: ohne Stornos, neueste zuerst, Beträge in Cent', () => {
  const v = vorlagenAus({ rechnungen: [
    { clientId: 'a', number: 'RE-1', customerName: 'Bäckerei', issueDate: '2026-10-01', totalGrossCents: 11900, currency: 'EUR', status: 'erstellt', kind: 'invoice' },
    { clientId: 'b', number: 'ST-1', customerName: 'Bäckerei', issueDate: '2026-12-01', totalGrossCents: -11900, status: 'erstellt', kind: 'storno' },
    { clientId: 'c', number: '', customerName: 'Metzger', issueDate: '2026-11-15', totalGrossCents: null, status: 'entwurf' },
    { number: 'kaputt' },
  ] });
  assert.deepEqual(v.map((r) => r.clientId), ['c', 'a']);
  assert.equal(v[0].entwurf, true);
  assert.equal(v[0].bruttoCent, null);
  assert.equal(v[1].bruttoCent, 11900);
  assert.deepEqual(vorlagenAus(null), []);
  assert.deepEqual(filterVorlagen(v, 're-1').map((r) => r.clientId), ['a']);
  assert.deepEqual(filterVorlagen(v, '  ').length, 2);
});

test('istBeendet und ersetztTermin', () => {
  assert.equal(istBeendet({ aktiv: false, endDatum: '2026-03-01', naechstesDatum: '2026-04-01' }, '2026-12-05'), true);
  assert.equal(istBeendet({ aktiv: false, endDatum: '', naechstesDatum: '2026-04-01' }, '2026-12-05'), false);
  assert.equal(istBeendet({ aktiv: true, endDatum: '2026-03-01', naechstesDatum: '2026-04-01' }, '2026-12-05'), false);
  assert.equal(ersetztTermin({ intervall: 'monat', anzahl: 1, naechstesDatum: '2026-12-20' }, '2026-12-05'), true);
  assert.equal(ersetztTermin({ intervall: 'monat', anzahl: 1, naechstesDatum: '2027-03-20' }, '2026-12-05'), false);
  assert.equal(ersetztTermin({ intervall: 'jahr', anzahl: 1, naechstesDatum: '2027-06-01' }, '2026-12-05'), true);
  assert.equal(ersetztTermin({ intervall: 'monat', anzahl: 1, naechstesDatum: '2026-11-01' }, '2026-12-05'), false);
});

test('serien.html: Auswahl einer Rechnung als Vorlage, Weg zum Editor bleibt', () => {
  const html = readFileSync(new URL('../../konto/serien.html', import.meta.url), 'utf8');
  assert.match(html, /id="vorlage"/);
  assert.match(html, /id="vorlage-liste"/);
  assert.match(html, /id="vorlage-neu" href="\/\?neu=serie"/);
  const js = readFileSync(new URL('../../konto/js/serien.js', import.meta.url), 'utf8');
  assert.match(js, /vonRechnung: vorlageId/);
  assert.doesNotMatch(js, /innerHTML/);
  const liste = readFileSync(new URL('../../konto/js/rechnungen.js', import.meta.url), 'utf8');
  assert.match(liste, /serien\.html\?vorlage=/);
});
