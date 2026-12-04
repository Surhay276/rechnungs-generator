// Reine Funktionen der Cloud-Daten: Monatsgrenzen (Europe/Berlin) und Spalten. Ohne Datenbank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { berlinerMonat, istSommerzeit, monatsanfangUtc, grenzeFuer, berlinVersatz } from '../daten/grenze.js';
import { rechnungsSpalten, kundenSpalten, bruttoCent } from '../daten/spalten.js';

test('Monatsanfang Berlin in UTC: Winter und Sommer', () => {
  assert.equal(monatsanfangUtc(2026, 1).toISOString(), '2025-12-31T23:00:00.000Z');
  assert.equal(monatsanfangUtc(2026, 4).toISOString(), '2026-03-31T22:00:00.000Z');
  assert.equal(monatsanfangUtc(2026, 10).toISOString(), '2026-09-30T22:00:00.000Z');
  assert.equal(monatsanfangUtc(2026, 11).toISOString(), '2026-10-31T23:00:00.000Z');
  assert.equal(monatsanfangUtc(2026, 13).toISOString(), '2026-12-31T23:00:00.000Z'); // Überlauf
});

test('berlinerMonat: Grenzen um Mitternacht deutscher Zeit', () => {
  // 31.12.2026 23:30 UTC = 01.01.2027 00:30 in Berlin
  assert.equal(berlinerMonat(new Date('2026-12-31T23:30:00Z')).monat, '2027-01');
  assert.equal(berlinerMonat(new Date('2026-12-31T22:59:59.999Z')).monat, '2026-12');
  // 30.04. 22:00 UTC = 01.05. 00:00 MESZ
  assert.equal(berlinerMonat(new Date('2026-04-30T22:00:00Z')).monat, '2026-05');
  assert.equal(berlinerMonat(new Date('2026-04-30T21:59:59Z')).monat, '2026-04');
  const m = berlinerMonat(new Date('2026-03-15T12:00:00Z'));
  assert.deepEqual([m.monat, m.von.toISOString(), m.bis.toISOString()],
    ['2026-03', '2026-02-28T23:00:00.000Z', '2026-03-31T22:00:00.000Z']);
  const o = berlinerMonat(new Date('2026-10-31T12:00:00Z'));
  assert.deepEqual([o.monat, o.von.toISOString(), o.bis.toISOString()],
    ['2026-10', '2026-09-30T22:00:00.000Z', '2026-10-31T23:00:00.000Z']);
});

test('Sommerzeit: Umstellung am letzten Sonntag im März und Oktober', () => {
  // 2026: 29.03. und 25.10., jeweils 01:00 UTC
  assert.equal(istSommerzeit(new Date('2026-03-29T00:59:59Z')), false);
  assert.equal(istSommerzeit(new Date('2026-03-29T01:00:00Z')), true);
  assert.equal(istSommerzeit(new Date('2026-10-25T00:59:59Z')), true);
  assert.equal(istSommerzeit(new Date('2026-10-25T01:00:00Z')), false);
});

test('Versatz stimmt mit Intl (Europe/Berlin) überein, stündlich über zwei Jahre', () => {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const start = Date.UTC(2025, 0, 1);
  for (let t = start; t < Date.UTC(2027, 0, 1); t += 3_600_000) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    const lokal = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    assert.equal(lokal - t, berlinVersatz(t), new Date(t).toISOString());
    assert.equal(berlinerMonat(t).monat, `${p.year}-${p.month}`);
  }
});

test('grenzeFuer: free 5, sonst keine', () => {
  assert.equal(grenzeFuer('free'), 5);
  assert.equal(grenzeFuer('plus'), null);
  assert.equal(grenzeFuer('pro'), null);
});

test('Spalten aus der Rechnung, Brutto in Cent', () => {
  const inv = {
    id: 'a', number: 'RE-1', status: 'entwurf', kind: 'invoice', date: '2026-12-01', currency: 'EUR',
    customer: { name: 'Muster GmbH' },
    items: [{ quantity: '2', unitPrice: '10,00', taxType: 'S19' }, { quantity: '1', unitPrice: '5,00', taxType: 'S7' }],
  };
  const s = rechnungsSpalten(inv, {});
  assert.equal(s.total_gross_cents, '2915'); // 2380 + 535
  assert.equal(s.issue_date, '2026-12-01');
  assert.equal(s.customer_name, 'Muster GmbH');
  // Kleinunternehmer: keine Steuer
  assert.equal(bruttoCent(inv, { kleinunternehmer: true }), 2500);
  // Abgeschlossen: eingefrorene Einstellungen gelten
  assert.equal(bruttoCent({ ...inv, status: 'erstellt', snapshot: { kleinunternehmer: false } }, { kleinunternehmer: true }), 2915);
  // Kaputte Daten: null statt Fehler
  assert.equal(bruttoCent({ items: [{ quantity: 'x', unitPrice: '1' }] }, {}), null);
  assert.equal(bruttoCent({}, {}), null);
  const leer = rechnungsSpalten({ status: 'entwurf', date: '2026-02-30', kind: 'BÖSE', currency: 'eur', customer: { name: 'x'.repeat(300) } });
  assert.equal(leer.issue_date, null);
  assert.equal(leer.kind, 'invoice');
  assert.equal(leer.currency, 'EUR');
  assert.equal(leer.customer_name.length, 200);
  assert.deepEqual(kundenSpalten({ name: ' Anna ', email: '' }), { name: 'Anna', email: null });
});
