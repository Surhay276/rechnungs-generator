// Unit-Tests Zahlstatus und Erinnerungen (TP18): Fälligkeit, Zahlstatus, Termine, Einstellungen, Vorlagen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  faelligkeit, zuZahlenCent, hatZahlstatus, zahlungsStatus, zahlstatusBerechnen, berlinerTag, berlinerTagesanfang,
  erinnerungenLesen, erinnerungenAendern, erinnerungAbTag, erinnerungFaellig, STANDARD_ERINNERUNGEN,
} from '../zahlung/faelligkeit.js';
import { erinnerungsMail, betragText } from '../zahlung/vorlagen.js';
import { absenderName, firmenDaten } from '../zahlung/erinnerung.js';
import { inStornierten, istStorniert, rechnungsNummer, stornierteNummern } from '../zahlung/storno.js';
import { dueDate } from '../../shared/dates.js';

const basis = { date: '2026-11-20', items: [{ description: 'Beratung', quantity: '1', unitPrice: '100,00', taxType: 'S19' }] };

test('Fälligkeit: Zahlungsziel in Tagen wie auf der Rechnung', () => {
  assert.equal(faelligkeit({ ...basis, paymentDays: 14 }), '2026-12-04');
  assert.equal(faelligkeit({ ...basis, paymentDays: '30' }), '2026-12-20');
  // gleiche Berechnung wie shared/dates.js dueDate (die die Rechnung druckt)
  for (const paymentDays of [0, 7, 10, 14, 30, 60]) {
    assert.equal(faelligkeit({ ...basis, paymentDays }), dueDate({ ...basis, paymentDays }));
  }
});

test('Fälligkeit: festes Datum, sofort, ungültig, Monats- und Jahreswechsel', () => {
  assert.equal(faelligkeit({ ...basis, paymentDays: 'custom', dueDate: '2027-01-15' }), '2027-01-15');
  // „Datum wählen“ ohne gültiges Datum: Rechnung druckt „sofort“, also Rechnungsdatum
  assert.equal(faelligkeit({ ...basis, paymentDays: 'custom', dueDate: '' }), '2026-11-20');
  assert.equal(faelligkeit({ ...basis, paymentDays: 'custom', dueDate: '2026-02-30' }), '2026-11-20');
  assert.equal(faelligkeit({ ...basis, paymentDays: 0 }), '2026-11-20');
  assert.equal(faelligkeit({ ...basis }), '2026-11-20');
  assert.equal(faelligkeit({ ...basis, date: '2026-12-20', paymentDays: 14 }), '2027-01-03');
  assert.equal(faelligkeit({ ...basis, date: '2028-02-15', paymentDays: 14 }), '2028-02-29');
  assert.equal(faelligkeit({ ...basis, date: 'kaputt', paymentDays: 14 }), null);
  assert.equal(faelligkeit(null), null);
});

test('Fälligkeit: Skonto ändert sie nicht, Storno hat keine', () => {
  assert.equal(faelligkeit({ ...basis, paymentDays: 30, skonto: { enabled: true, percent: '2', days: 10 } }), '2026-12-20');
  assert.equal(faelligkeit({ ...basis, kind: 'storno', paymentDays: 14 }), null);
});

test('zuZahlenCent: Brutto, Abschläge, Kleinunternehmer aus dem Snapshot, Rückfall', () => {
  assert.equal(zuZahlenCent(basis, {}), 11900);
  // Schlussrechnung: Abschläge gehen ab („Noch zu zahlen“)
  const schluss = { ...basis, kind: 'final', prepayments: [{ number: 'A-1', date: '2026-10-01', gross: '50,00', tax: '7,98' }] };
  assert.equal(zuZahlenCent(schluss, {}), 6900);
  // abgeschlossen mit eingefrorenem Kleinunternehmer-Status
  const ku = { ...basis, status: 'erstellt', snapshot: { company: {}, kleinunternehmer: true } };
  assert.equal(zuZahlenCent(ku, { kleinunternehmer: false }), 10000);
  assert.equal(zuZahlenCent({ items: 'kaputt' }, {}, '4200'), 4200);
  assert.equal(zuZahlenCent(null, {}, null), null);
});

test('Zahlstatus: offen, teilweise, bezahlt, überfällig, keiner', () => {
  const s = (o) => zahlstatusBerechnen({ kind: 'invoice', betragCent: 10000, bezahltCent: 0, dueDate: '2026-12-01', heute: '2026-12-01', ...o });
  assert.deepEqual(s({}), { zahlstatus: 'offen', offenCents: 10000, tageUeberfaellig: 0 });
  assert.deepEqual(s({ bezahltCent: 2500 }), { zahlstatus: 'teilweise', offenCents: 7500, tageUeberfaellig: 0 });
  assert.deepEqual(s({ bezahltCent: 10000, heute: '2026-12-31' }), { zahlstatus: 'bezahlt', offenCents: 0, tageUeberfaellig: 0 });
  assert.deepEqual(s({ heute: '2026-12-04' }), { zahlstatus: 'ueberfaellig', offenCents: 10000, tageUeberfaellig: 3 });
  assert.equal(s({ kind: 'storno' }).zahlstatus, 'keiner');
  assert.equal(s({ betragCent: 0 }).zahlstatus, 'keiner');
  assert.equal(s({ betragCent: -500 }).zahlstatus, 'keiner');
  assert.equal(hatZahlstatus('invoice', null), false);
  assert.equal(zahlungsStatus(10000, 0), 'offen');
  assert.equal(zahlungsStatus(10000, 1), 'teilweise');
  assert.equal(zahlungsStatus(10000, 10000), 'bezahlt');
});

test('Berliner Kalendertag und Tagesanfang (Sommer- und Winterzeit)', () => {
  assert.equal(berlinerTag(new Date('2026-12-03T23:30:00Z')), '2026-12-04');
  assert.equal(berlinerTag(new Date('2026-12-03T22:59:59Z')), '2026-12-03');
  assert.equal(berlinerTag(new Date('2026-07-01T22:00:00Z')), '2026-07-02');
  assert.equal(berlinerTagesanfang('2026-12-04').toISOString(), '2026-12-03T23:00:00.000Z');
  assert.equal(berlinerTagesanfang('2026-07-02').toISOString(), '2026-07-01T22:00:00.000Z');
  assert.equal(berlinerTagesanfang('2026-03-29').toISOString(), '2026-03-28T23:00:00.000Z'); // Umstellungstag
  assert.equal(berlinerTagesanfang('2026-10-25').toISOString(), '2026-10-24T22:00:00.000Z');
});

test('Einstellungen: Standard aus, Grenzen geprüft, Unbekanntes ignoriert', () => {
  assert.deepEqual(erinnerungenLesen(null), STANDARD_ERINNERUNGEN);
  assert.equal(STANDARD_ERINNERUNGEN.aktiv, false);
  assert.deepEqual(erinnerungenLesen({ erinnerungen: { aktiv: true, maxAnzahl: 99, abstandTage: 10, x: 1 } }),
    { ...STANDARD_ERINNERUNGEN, aktiv: true, abstandTage: 10 });
  const ok = erinnerungenAendern(STANDARD_ERINNERUNGEN, { aktiv: true, tageNachFaelligkeit: 5, kopieAnMich: true, sprache: 'en' });
  assert.deepEqual(ok, { ok: true, wert: { ...STANDARD_ERINNERUNGEN, aktiv: true, tageNachFaelligkeit: 5, kopieAnMich: true, sprache: 'en' } });
  for (const falsch of [{ aktiv: 'ja' }, { maxAnzahl: 0 }, { maxAnzahl: 6 }, { abstandTage: 1 }, { tageNachFaelligkeit: 1.5 }, { sprache: 'fr' }]) {
    const r = erinnerungenAendern(STANDARD_ERINNERUNGEN, falsch);
    assert.equal(r.ok, false, JSON.stringify(falsch));
    assert.doesNotMatch(r.meldung, /[–—]/);
  }
  assert.equal(erinnerungenAendern(STANDARD_ERINNERUNGEN, null).ok, false);
});

test('Termin: Fälligkeit plus Tage, Abstand, Höchstzahl, einmal je Tag', () => {
  const einstellungen = { ...STANDARD_ERINNERUNGEN, aktiv: true }; // 3 Tage, Abstand 7, max 2
  const f = (o) => erinnerungFaellig({ dueDate: '2026-12-01', anzahl: 0, letzteTag: null, einstellungen, heute: '2026-12-04', ...o });
  assert.equal(erinnerungAbTag({ dueDate: '2026-12-01', anzahl: 0, letzteTag: null, einstellungen }), '2026-12-04');
  assert.equal(f({}), true);
  assert.equal(f({ heute: '2026-12-03' }), false);
  assert.equal(f({ anzahl: 1, letzteTag: '2026-12-04', heute: '2026-12-10' }), false);
  assert.equal(f({ anzahl: 1, letzteTag: '2026-12-04', heute: '2026-12-11' }), true);
  assert.equal(f({ anzahl: 2, letzteTag: '2026-12-04', heute: '2027-01-30' }), false);
  assert.equal(f({ anzahl: 0, letzteTag: '2026-12-04', heute: '2026-12-04' }), false);
  assert.equal(f({ dueDate: null }), false);
});

test('Vorlage: de, en, tr mit Betrag, Datum, Bank und gegenstandslos-Satz, HTML escaped', () => {
  const o = {
    firma: 'Muster <GmbH>', nummer: 'RE-2026-007', datum: '2026-11-20', faellig: '2026-12-04', offenCents: 123456,
    waehrung: 'EUR', bankverbindung: { bank: 'Sparkasse', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX' }, mitAnhang: true,
  };
  const de = erinnerungsMail({ ...o, sprache: 'de' });
  assert.equal(de.subject, 'Zahlungserinnerung zur Rechnung RE-2026-007');
  assert.match(de.text, /1\.234,56\s€/);
  assert.match(de.text, /20\.11\.2026/);
  assert.match(de.text, /04\.12\.2026/);
  assert.match(de.text, /IBAN: DE89 3704 0044 0532 0130 00/);
  assert.match(de.text, /Falls Sie schon bezahlt haben, betrachten Sie diese Nachricht bitte als gegenstandslos\./);
  assert.match(de.text, /im Anhang/);
  assert.doesNotMatch(de.text, /[–—]/);
  assert.doesNotMatch(de.text, /\b(du|dein|dich)\b/i);
  assert.match(de.html, /Muster &lt;GmbH&gt;/);
  assert.doesNotMatch(de.html, /<GmbH>/);
  const en = erinnerungsMail({ ...o, sprache: 'en' });
  assert.match(en.subject, /^Payment reminder/);
  assert.match(en.text, /€1,234\.56/);
  assert.match(en.text, /disregard/);
  const tr = erinnerungsMail({ ...o, sprache: 'tr' });
  assert.match(tr.subject, /ödeme hatırlatması/);
  assert.equal(erinnerungsMail({ ...o, sprache: 'fr' }).sprache, 'de');
  const ohneBank = erinnerungsMail({ ...o, bankverbindung: {}, mitAnhang: false });
  assert.doesNotMatch(ohneBank.text, /IBAN|Anhang/);
  assert.match(betragText(5, 'USD', 'de'), /0,05/);
});

test('Absender und Firmendaten', () => {
  assert.equal(absenderName('Muster GmbH'), 'Muster GmbH über Saldwell');
  assert.equal(absenderName('A "B" <c>'), 'A B c über Saldwell');
  assert.equal(absenderName(''), 'Saldwell');
  const f = firmenDaten({ name: 'Konto', settings: { company: { name: 'Neu GmbH', email: 'kasse@neu.test' } } },
    { snapshot: { company: { name: 'Alt GmbH', iban: 'DE89370400440532013000', email: 'alt@alt.test' } } });
  assert.deepEqual(f, { name: 'Neu GmbH', email: 'kasse@neu.test', bankverbindung: { bank: null, iban: 'DE89370400440532013000', bic: null } });
  assert.equal(firmenDaten({ name: 'Konto', settings: {} }, null).name, 'Konto');
});

test('Storniert: Zahlstatus storniert, nichts offen, nie überfällig; Storno selbst bleibt keiner', () => {
  const basis = { kind: 'invoice', betragCent: 11900, bezahltCent: 0, dueDate: '2026-11-01', heute: '2026-12-01' };
  assert.equal(zahlstatusBerechnen(basis).zahlstatus, 'ueberfaellig');
  assert.deepEqual(zahlstatusBerechnen({ ...basis, storniert: true }), { zahlstatus: 'storniert', offenCents: 0, tageUeberfaellig: 0 });
  assert.deepEqual(zahlstatusBerechnen({ ...basis, bezahltCent: 5000, storniert: true }), { zahlstatus: 'storniert', offenCents: 0, tageUeberfaellig: 0 });
  assert.equal(zahlstatusBerechnen({ ...basis, kind: 'storno', betragCent: -11900, storniert: true }).zahlstatus, 'keiner');
});

test('Storniert: Nummer final_number vor number, Menge, Storno nie storniert', () => {
  assert.equal(rechnungsNummer({ number: 'E-1', final_number: 'RE-1' }), 'RE-1');
  assert.equal(rechnungsNummer({ number: 'RE-2', final_number: null }), 'RE-2');
  assert.equal(rechnungsNummer({}), null);
  const menge = new Set(['RE-1']);
  assert.ok(inStornierten(menge, { number: 'E-1', final_number: 'RE-1', kind: 'invoice' }));
  assert.ok(!inStornierten(menge, { number: 'RE-1', final_number: 'RE-1', kind: 'storno' }));
  assert.ok(!inStornierten(menge, { number: 'RE-2', kind: 'invoice' }));
  assert.ok(!inStornierten(undefined, { number: 'RE-1', kind: 'invoice' }));
});

test('Storniert: Abfragen sind auf die Firma beschränkt und nehmen nur abgeschlossene, nicht gelöschte Stornos', async () => {
  const anfragen = [];
  const conn = {
    async query(sql, werte) {
      anfragen.push({ sql, werte });
      if (/DISTINCT/.test(sql)) return [[{ nummer: 'RE-1' }, { nummer: null }, { nummer: '' }, { nummer: 'RE-2' }]];
      return [[werte[1] === 'RE-1' ? { ja: 1 } : undefined]];
    },
  };
  assert.deepEqual([...await stornierteNummern(conn, 'F1')], ['RE-1', 'RE-2']);
  assert.equal(await istStorniert(conn, 'F1', { number: 'RE-1', kind: 'invoice' }), true);
  assert.equal(await istStorniert(conn, 'F1', { number: 'RE-9', kind: 'invoice' }), false);
  assert.equal(await istStorniert(conn, 'F1', { number: 'RE-1', kind: 'storno' }), false);
  assert.equal(anfragen.length, 3);
  for (const { sql, werte } of anfragen) {
    assert.match(sql, /company_id = \?/);
    assert.match(sql, /kind = 'storno' AND status = 'erstellt' AND deleted_at IS NULL/);
    assert.match(sql, /JSON_UNQUOTE\(JSON_EXTRACT\(data, '\$\.reference\.number'\)\)/);
    assert.equal(werte[0], 'F1');
  }
});
