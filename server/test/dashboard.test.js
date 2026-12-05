// Dashboard (reine Logik): Berliner Monat, Kennzahlen je Währung, Teilzahlungen, Storno, letzte Rechnungen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  imMonat, kennzahlenBerechnen, letzterEintrag, monatsDaten, zahlstatusJeRechnung,
} from '../dashboard/kern.js';
import { kontext } from '../zahlung/kern.js';

const FIRMA = { plan: 'free', settings: {}, plusSettings: {} };
const JETZT = new Date('2026-12-05T10:00:00Z');
let nr = 0;

/** Abgeschlossene Rechnung als Datenbankzeile (Spalten wie zahlung/kern.js). */
function zeile(o = {}) {
  nr += 1;
  return {
    id: `id${nr}`, client_id: `c${nr}`, number: `RE-${nr}`, final_number: `RE-${nr}`, kind: 'invoice', status: 'erstellt',
    issue_date: '2026-11-01', due_date: '2026-12-15', customer_name: 'Kunde AG', currency: 'EUR',
    total_gross_cents: '11900', paid_cents: '0', payment_status: 'offen', paid_at: null, sent_at: new Date('2026-11-01T09:00:00Z'),
    reminder_count: 0, last_reminder_at: null, reminders_paused: 0, dunning_level: 0, dunning_paused: 0,
    updated_at: new Date('2026-11-01T09:00:00Z'), ...o,
  };
}

function auswerten(zeilen, zahlungen = new Map(), jetzt = JETZT) {
  const status = zahlstatusJeRechnung(zeilen, new Map(), FIRMA, kontext(FIRMA, jetzt));
  return { status, ...kennzahlenBerechnen(status, zahlungen, monatsDaten(jetzt).monat) };
}

test('Monat und Reset nach Berliner Zeit, auch Dezember zu Januar', () => {
  assert.deepEqual(monatsDaten(JETZT), { monat: '2026-12', naechsterReset: '2027-01-01', heute: '2026-12-05' });
  // 31.12. 23:30 UTC ist in Berlin schon der 1.1. (MEZ, UTC+1)
  assert.deepEqual(monatsDaten(new Date('2026-12-31T23:30:00Z')), { monat: '2027-01', naechsterReset: '2027-02-01', heute: '2027-01-01' });
  assert.equal(monatsDaten(new Date('2026-12-31T22:59:59Z')).monat, '2026-12');
  // Sommerzeit: 31.03. 22:30 UTC ist in Berlin der 1.4. 00:30 (MESZ, UTC+2)
  assert.equal(monatsDaten(new Date('2026-03-31T22:30:00Z')).monat, '2026-04');
  assert.equal(monatsDaten(new Date('2026-03-31T21:59:00Z')).monat, '2026-03');
  assert.equal(monatsDaten(new Date('2026-11-15T12:00:00Z')).naechsterReset, '2026-12-01');
  assert.equal(imMonat('2026-12-31', '2026-12'), true);
  assert.equal(imMonat('2027-01-01', '2026-12'), false);
  assert.equal(imMonat(null, '2026-12'), false);
});

test('offen, überfällig und Teilzahlungen je Währung', () => {
  const a = zeile({ total_gross_cents: '10000' });                                   // offen 100 EUR
  const b = zeile({ total_gross_cents: '20000', due_date: '2026-11-20', paid_cents: '5000', payment_status: 'teilweise' }); // überfällig 150 EUR
  const c = zeile({ total_gross_cents: '30000', currency: 'USD', due_date: '2026-12-01' }); // überfällig 300 USD
  const d = zeile({ total_gross_cents: '40000', paid_cents: '40000', payment_status: 'bezahlt', paid_at: '2026-12-02' });
  const zahlungen = new Map([
    ['id2', { anzahl: 2, monatCents: 3000 }],  // 2000 im November, 3000 im Dezember
    ['id4', { anzahl: 1, monatCents: 40000 }],
  ]);
  const { kennzahlen, schritte, status } = auswerten([a, b, c, d], zahlungen);
  assert.deepEqual(kennzahlen.offen, { anzahl: 3, summen: { EUR: 25000, USD: 30000 } });
  assert.deepEqual(kennzahlen.ueberfaellig, { anzahl: 2, summen: { EUR: 15000, USD: 30000 } });
  assert.deepEqual(kennzahlen.bezahltMonat, { anzahl: 2, summen: { EUR: 43000 } });
  assert.equal(schritte.ueberfaellig, 2);
  assert.equal(schritte.ungesendet, 0);
  assert.equal(status.get('id2').e.zahlstatus, 'ueberfaellig');
  assert.equal(status.get('id3').e.tageUeberfaellig, 4);
});

test('Storno zählt nie als offen, nicht als ungesendet und nicht als Zahlung', () => {
  const s = zeile({ kind: 'storno', total_gross_cents: '-11900', due_date: null, sent_at: null, paid_at: '2026-12-01', paid_cents: '0' });
  const s2 = zeile({ kind: 'storno', total_gross_cents: '11900', due_date: null, sent_at: null });
  const { kennzahlen, schritte, status } = auswerten([s, s2], new Map([['id' + nr, { anzahl: 1, monatCents: 500 }]]));
  assert.deepEqual(kennzahlen.offen, { anzahl: 0, summen: {} });
  assert.deepEqual(kennzahlen.bezahltMonat, { anzahl: 0, summen: {} });
  assert.equal(schritte.ungesendet, 0);
  assert.equal(status.get(s.id).e.zahlstatus, 'keiner');
  assert.equal(status.get(s.id).e.dueDate, null);
});

test('stornierte Rechnung (abgeschlossenes Storno verweist auf sie) zählt nicht als offen, überfällig oder ungesendet', () => {
  const original = zeile({ number: 'RE-77', final_number: 'RE-77', due_date: '2026-11-15', sent_at: null });
  const andere = zeile({ due_date: '2026-11-15' });
  const zeilen = [original, andere];
  const status = zahlstatusJeRechnung(zeilen, new Map(), FIRMA, kontext(FIRMA, JETZT, new Set(['RE-77'])));
  const { kennzahlen, schritte } = kennzahlenBerechnen(status, new Map(), monatsDaten(JETZT).monat);
  const e = status.get(original.id).e;
  assert.equal(e.zahlstatus, 'storniert');
  assert.equal(e.offenCents, 0);
  assert.equal(e.erinnerungen.naechste, null);
  assert.deepEqual(kennzahlen.offen, { anzahl: 1, summen: { EUR: 11900 } });
  assert.deepEqual(kennzahlen.ueberfaellig, { anzahl: 1, summen: { EUR: 11900 } });
  assert.deepEqual(schritte, { ungesendet: 0, ueberfaellig: 1 });
  assert.equal(letzterEintrag(original, status.get(original.id)).zahlstatus, 'storniert');
  // ohne Storno wäre sie überfällig und ungesendet
  const ohne = auswerten([zeile({ due_date: '2026-11-15', sent_at: null })]);
  assert.deepEqual(ohne.schritte, { ungesendet: 1, ueberfaellig: 1 });
});

test('als bezahlt markiert ohne Zahlungszeilen zählt im Monat von paid_at', () => {
  const dez = zeile({ total_gross_cents: '5000', paid_cents: '5000', payment_status: 'bezahlt', paid_at: '2026-12-01' });
  const nov = zeile({ total_gross_cents: '7000', paid_cents: '7000', payment_status: 'bezahlt', paid_at: '2026-11-30' });
  const ohneCent = zeile({ total_gross_cents: '9000', currency: 'CHF', paid_cents: '0', payment_status: 'bezahlt', paid_at: '2026-12-03' });
  const { kennzahlen } = auswerten([dez, nov, ohneCent]);
  assert.deepEqual(kennzahlen.bezahltMonat, { anzahl: 2, summen: { EUR: 5000, CHF: 9000 } });
  // Zahlungszeilen haben Vorrang: Zeilen nur im November, also nichts im Dezember
  const { kennzahlen: k2 } = auswerten([zeile({ total_gross_cents: '5000', paid_cents: '5000', payment_status: 'bezahlt', paid_at: '2026-12-01' })],
    new Map([['id' + nr, { anzahl: 1, monatCents: 0 }]]));
  assert.deepEqual(k2.bezahltMonat, { anzahl: 0, summen: {} });
});

test('Zahlungen im Januar zählen am 1.1. Berliner Zeit, nicht im Dezember', () => {
  const r = zeile({ total_gross_cents: '10000', paid_cents: '10000', payment_status: 'bezahlt', paid_at: '2026-12-31' });
  const silvester = auswerten([r], new Map(), new Date('2026-12-31T22:00:00Z'));
  assert.deepEqual(silvester.kennzahlen.bezahltMonat, { anzahl: 1, summen: { EUR: 10000 } });
  const neujahr = auswerten([r], new Map(), new Date('2026-12-31T23:30:00Z'));
  assert.deepEqual(neujahr.kennzahlen.bezahltMonat, { anzahl: 0, summen: {} });
});

test('ungesendet: abgeschlossen, offen und ohne sentAt', () => {
  const offen = zeile({ sent_at: null });
  const bezahlt = zeile({ sent_at: null, paid_cents: '11900', payment_status: 'bezahlt' });
  const gesendet = zeile();
  const { schritte } = auswerten([offen, bezahlt, gesendet]);
  assert.equal(schritte.ungesendet, 1);
});

test('letzte: Entwurf ohne Zahlstatus, abgeschlossene mit Zahlstatus', () => {
  const entwurf = zeile({
    status: 'entwurf', final_number: null, number: 'RE-E', due_date: null, total_gross_cents: null, sent_at: null,
    data: { kind: 'invoice', date: '2026-12-01', paymentDays: 14, items: [] },
  });
  const e = letzterEintrag(entwurf, undefined);
  assert.equal(e.status, 'entwurf');
  assert.equal(e.zahlstatus, null);
  assert.equal(e.tageUeberfaellig, null);
  assert.equal(e.dueDate, '2026-12-15');
  assert.equal(e.totalGrossCents, null);
  assert.equal(e.sentAt, null);
  const r = zeile({ due_date: '2026-11-30' });
  const { status } = auswerten([r]);
  const l = letzterEintrag(r, status.get(r.id));
  assert.deepEqual(Object.keys(l), ['clientId', 'number', 'customerName', 'kind', 'status', 'issueDate', 'dueDate',
    'totalGrossCents', 'currency', 'zahlstatus', 'tageUeberfaellig', 'sentAt', 'updatedAt']);
  assert.equal(l.status, 'erstellt');
  assert.equal(l.zahlstatus, 'ueberfaellig');
  assert.equal(l.tageUeberfaellig, 5);
  assert.equal(l.totalGrossCents, 11900);
  assert.equal(l.sentAt, '2026-11-01T09:00:00.000Z');
});
