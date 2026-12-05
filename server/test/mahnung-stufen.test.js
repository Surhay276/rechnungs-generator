// Unit-Tests Mahnstufen, Beträge, Einstellungen, Vorlagen und PDF (Phase G, Teil 4), ohne Datenbank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STANDARD_MAHNUNGEN, mahnungenLesen, mahnungenAendern, mahnungAb, mahnungFaellig, mahnBetraege,
} from '../mahnung/stufen.js';
import { mahnungsMail, mahnungVorlageText, betragsZeilen, TEXTE } from '../mahnung/vorlagen.js';
import { mahnungPdf, mahnungDateiname } from '../mahnung/pdf.js';
import { sampleInvoice, sampleSettings } from '../../shared/samples.mjs';

const E = mahnungenLesen({});
const ERINNERUNGEN = { aktiv: true, maxAnzahl: 2 };

test('Standard: aus, 3 Stufen ohne Gebühr, Zahlungsziel 7 Tage', () => {
  assert.equal(E.aktiv, false);
  assert.deepEqual(E.stufen, [{ tage: 7, gebuehrCents: 0 }, { tage: 14, gebuehrCents: 0 }, { tage: 14, gebuehrCents: 0 }]);
  assert.equal(E.zahlungszielTage, 7);
  assert.equal(E.kundenart, 'auto');
  // Standard bleibt unverändert, auch wenn eine Kopie geändert wird
  E.stufen[0].tage = 99;
  assert.equal(STANDARD_MAHNUNGEN.stufen[0].tage, 7);
  E.stufen[0].tage = 7;
});

test('Einstellungen lesen und ändern mit Prüfung', () => {
  const kaputt = mahnungenLesen({ mahnungen: { aktiv: 'ja', zahlungszielTage: 99, stufen: [{ tage: 0 }, { gebuehrCents: 500 }], sprache: 'fr' } });
  assert.equal(kaputt.aktiv, false);
  assert.equal(kaputt.zahlungszielTage, 7);
  assert.equal(kaputt.stufen[0].tage, 7);
  assert.equal(kaputt.stufen[1].gebuehrCents, 500);
  assert.equal(kaputt.sprache, null);

  let r = mahnungenAendern(E, { aktiv: true, zahlungszielTage: 10, kundenart: 'unternehmen', stufen: [{ tage: 5 }, { tage: 10, gebuehrCents: 250 }, {}] });
  assert.equal(r.ok, true);
  assert.equal(r.wert.aktiv, true);
  assert.equal(r.wert.zahlungszielTage, 10);
  assert.deepEqual(r.wert.stufen, [{ tage: 5, gebuehrCents: 0 }, { tage: 10, gebuehrCents: 250 }, { tage: 14, gebuehrCents: 0 }]);
  for (const falsch of [{ aktiv: 1 }, { zahlungszielTage: 0 }, { stufen: [{}, {}] }, { stufen: [{ tage: 1.5 }, {}, {}] },
    { stufen: [{ gebuehrCents: -1 }, {}, {}] }, { stufen: [{ gebuehrCents: 2501 }, {}, {}] }, { sprache: 'fr' }, { kundenart: 'privat' }]) {
    r = mahnungenAendern(E, falsch);
    assert.equal(r.ok, false, JSON.stringify(falsch));
    assert.doesNotMatch(r.meldung, /[–—]/);
  }
});

test('Stufe 1 erst nach den Erinnerungen', () => {
  const basis = { dueDate: '2026-11-20', stufe: 0, letzteMahnungTag: null, einstellungen: E, erinnerungen: ERINNERUNGEN };
  assert.deepEqual(mahnungAb({ ...basis, erinnerungAnzahl: 1, letzteErinnerungTag: '2026-11-23' }),
    { stufe: 1, ab: null, grund: 'erinnerungen_laufen' });
  assert.deepEqual(mahnungAb({ ...basis, erinnerungAnzahl: 2, letzteErinnerungTag: '2026-11-30' }),
    { stufe: 1, ab: '2026-12-07', grund: 'ok' });
  // Erinnerungen aus: ab Fälligkeit
  assert.deepEqual(mahnungAb({ ...basis, erinnerungen: { aktiv: false, maxAnzahl: 2 }, erinnerungAnzahl: 0, letzteErinnerungTag: null }),
    { stufe: 1, ab: '2026-11-27', grund: 'ok' });
  const heute = (h, extra = {}) => mahnungFaellig({ ...basis, erinnerungAnzahl: 2, letzteErinnerungTag: '2026-11-30', heute: h, ...extra });
  assert.equal(heute('2026-12-06'), false);
  assert.equal(heute('2026-12-07'), true);
  assert.equal(heute('2026-12-20'), true);
});

test('Stufe 2 und 3 nach Abstand, höchstens 3 Stufen, eine je Tag', () => {
  const o = { dueDate: '2026-11-20', erinnerungAnzahl: 2, letzteErinnerungTag: '2026-11-30', einstellungen: E, erinnerungen: ERINNERUNGEN };
  assert.deepEqual(mahnungAb({ ...o, stufe: 1, letzteMahnungTag: '2026-12-07' }), { stufe: 2, ab: '2026-12-21', grund: 'ok' });
  assert.deepEqual(mahnungAb({ ...o, stufe: 2, letzteMahnungTag: '2026-12-21' }), { stufe: 3, ab: '2027-01-04', grund: 'ok' });
  assert.deepEqual(mahnungAb({ ...o, stufe: 3, letzteMahnungTag: '2027-01-04' }), { stufe: null, ab: null, grund: 'max_stufe' });
  assert.equal(mahnungFaellig({ ...o, stufe: 1, letzteMahnungTag: '2026-12-07', heute: '2026-12-20' }), false);
  assert.equal(mahnungFaellig({ ...o, stufe: 1, letzteMahnungTag: '2026-12-07', heute: '2026-12-21' }), true);
  assert.equal(mahnungFaellig({ ...o, stufe: 3, letzteMahnungTag: '2027-01-04', heute: '2027-03-01' }), false);
  // gleicher Tag wie die letzte Mahnung: nie
  const eins = mahnungenLesen({ mahnungen: { stufen: [{ tage: 1 }, { tage: 1 }, { tage: 1 }] } });
  assert.equal(mahnungFaellig({ ...o, einstellungen: eins, stufe: 1, letzteMahnungTag: '2026-12-07', heute: '2026-12-07' }), false);
  // nicht überfällig: nie
  assert.equal(mahnungFaellig({ ...o, erinnerungen: { aktiv: false }, stufe: 0, letzteMahnungTag: null, heute: '2026-11-20' }), false);
});

test('Beträge: Geschäftskunde mit Zinsen, Pauschale, Gebühr angerechnet', () => {
  const e = mahnungenLesen({ mahnungen: { stufen: [{ gebuehrCents: 0 }, { gebuehrCents: 500 }, { gebuehrCents: 500 }] } });
  // 119,00 €, fällig 20.11.2026, erste Mahnung 07.12.2026 (Verzug ab 08.12.), Stichtag 21.12.2026:
  // 08.12. bis 21.12. = 14 Tage × 10,52 %: 11900 × 14 × 1052 / 3650000 = 48,02 → 48
  const basis = { stufe: 2, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2026-12-21', geschaeftskunde: true, ersteMahnungTag: '2026-12-07' };
  const b = mahnBetraege({ ...basis, einstellungen: e });
  assert.equal(b.zinsen, 48);
  assert.equal(b.zinsenVon, '2026-12-08');
  assert.equal(b.satzBp, 1052);
  assert.equal(b.pauschale, 4000);
  assert.equal(b.gebuehr, 0); // 5,00 € gehen in der Pauschale auf (§ 288 Abs. 5 Satz 3 BGB)
  assert.equal(b.summe, 11900 + 48 + 4000);
  assert.equal(b.zahlbarBis, '2026-12-28');
  // ohne Pauschale: nur die Gebühr der Stufe 2 (Stufe 1 hat den Verzug erst begründet)
  const ohne = mahnBetraege({ ...basis, einstellungen: { ...e, pauschale: false } });
  assert.equal(ohne.gebuehr, 500);
  assert.equal(ohne.summe, 11900 + 48 + 500);
  // Zinsen aus
  assert.equal(mahnBetraege({ ...basis, einstellungen: { ...e, zinsen: false } }).zinsen, 0);
});

test('Beträge: Geschäftskunde, Stufe 1 vor Ablauf von 30 Tagen begründet erst den Verzug', () => {
  const e = mahnungenLesen({ mahnungen: { stufen: [{ gebuehrCents: 500 }, { gebuehrCents: 500 }, { gebuehrCents: 500 }] } });
  // Fällig 20.11., Mahnung 07.12.: noch kein Verzug, also keine Zinsen, keine Pauschale, keine Gebühr
  const eins = mahnBetraege({ stufe: 1, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2026-12-07', geschaeftskunde: true, einstellungen: { ...e, pauschale: true } });
  assert.equal(eins.zinsen, 0);
  assert.equal(eins.zinsenVon, null);
  assert.equal(eins.pauschale, 0);
  assert.equal(eins.gebuehr, 0);
  assert.equal(eins.summe, 11900);
  // Erste Mahnung erst nach 30 Tagen (Verzug seit 21.12. nach § 286 Abs. 3): Zinsen ab 21.12., Pauschale, Gebühr zählt
  const spaet = mahnBetraege({ stufe: 1, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2026-12-28', geschaeftskunde: true, einstellungen: { ...e, pauschale: false } });
  assert.equal(spaet.zinsenVon, '2026-12-21');
  assert.equal(spaet.gebuehr, 500);
  const spaetP = mahnBetraege({ stufe: 1, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2026-12-28', geschaeftskunde: true, einstellungen: e });
  assert.equal(spaetP.pauschale, 4000);
  assert.equal(spaetP.gebuehr, 0);
  // Stufe 2 nach später erster Mahnung: Gebühren beider Stufen
  const zwei = mahnBetraege({ stufe: 2, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2027-01-05', geschaeftskunde: true, ersteMahnungTag: '2026-12-28', einstellungen: { ...e, pauschale: false } });
  assert.equal(zwei.zinsenVon, '2026-12-21');
  assert.equal(zwei.gebuehr, 1000);
});

test('Beträge: Verbraucher zahlen die Gebühr der ersten Mahnung nicht', () => {
  const e = mahnungenLesen({ mahnungen: { stufen: [{ gebuehrCents: 500 }, { gebuehrCents: 300 }, { gebuehrCents: 300 }] } });
  const eins = mahnBetraege({ stufe: 1, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2026-12-07', geschaeftskunde: false, einstellungen: e });
  assert.equal(eins.gebuehr, 0);
  assert.equal(eins.summe, 11900);
  const zwei = mahnBetraege({ stufe: 2, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2026-12-21', geschaeftskunde: false, ersteMahnungTag: '2026-12-07', einstellungen: { ...e, zinsen: false } });
  assert.equal(zwei.gebuehr, 300);
  const drei = mahnBetraege({ stufe: 3, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2027-01-04', geschaeftskunde: false, ersteMahnungTag: '2026-12-07', einstellungen: { ...e, zinsen: false } });
  assert.equal(drei.gebuehr, 600);
});

test('Beträge: Verbraucher erst nach der ersten Mahnung verzinst, keine Pauschale, Teilzahlung', () => {
  const eins = mahnBetraege({ stufe: 1, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2026-12-07', geschaeftskunde: false, einstellungen: E });
  assert.equal(eins.zinsen, 0);
  assert.equal(eins.pauschale, 0);
  assert.equal(eins.summe, 11900);
  // Stufe 2: Zinsen ab 08.12. bis 21.12. = 14 Tage, Teilzahlung 50,00 € am 15.12.
  // 7 × 11900 + 7 × 6900 = 131600; × 652 / 3650000 = 23,51 → 24
  const zwei = mahnBetraege({
    stufe: 2, betragCent: 11900, zahlungen: [{ datum: '2026-12-15', betragCent: 5000 }], dueDate: '2026-11-20', stichtag: '2026-12-21',
    geschaeftskunde: false, ersteMahnungTag: '2026-12-07', einstellungen: E,
  });
  assert.equal(zwei.bezahlt, 5000);
  assert.equal(zwei.offen, 6900);
  assert.equal(zwei.zinsen, 24);
  assert.equal(zwei.satzBp, 652);
  assert.equal(zwei.summe, 6924);
});

test('Vorlagen: drei Sprachen, Sie-Ton, keine Gedankenstriche', () => {
  const b = mahnBetraege({ stufe: 3, betragCent: 11900, dueDate: '2026-11-20', stichtag: '2027-01-04', geschaeftskunde: true, ersteMahnungTag: '2026-12-07', einstellungen: E });
  for (const sprache of ['de', 'en', 'tr']) {
    for (const stufe of [1, 2, 3]) {
      const m = mahnungsMail({
        sprache, stufe, firma: 'Muster <GmbH>', nummer: 'RE-1', datum: '2026-11-06', faellig: '2026-11-20', vorigeMahnung: '2026-12-21',
        betraege: { ...b, stufe }, waehrung: 'EUR', bankverbindung: { iban: 'DE89370400440532013000', bank: 'Bank' }, nachricht: 'Hallo\nWelt',
      });
      assert.doesNotMatch(m.subject + m.text + m.html, /[–—]/, `${sprache} ${stufe}`);
      // Eigene Nachricht ersetzt die Vorlage ganz (wie bei Rechnung und Angebot)
      assert.equal(m.text, 'Hallo\nWelt\n');
      const o = {
        sprache, stufe, firma: 'Muster <GmbH>', nummer: 'RE-1', datum: '2026-11-06', faellig: '2026-11-20', vorigeMahnung: '2026-12-21',
        betraege: { ...b, stufe }, waehrung: 'EUR', bankverbindung: { iban: 'DE89370400440532013000', bank: 'Bank' },
      };
      const standard = mahnungsMail(o);
      assert.match(standard.html, /Muster &lt;GmbH&gt;/);
      assert.match(standard.text, /DE89 3704/);
      assert.doesNotMatch(standard.subject + standard.text + standard.html, /[–—]/, `${sprache} ${stufe}`);
      // Vorlage im Dialog unverändert gesendet: dieselbe Mail, Gruß nur einmal
      const vorlage = mahnungVorlageText(o);
      assert.equal(mahnungsMail({ ...o, nachricht: vorlage }).text, standard.text);
      assert.equal(mahnungsMail({ ...o, nachricht: vorlage }).html, standard.html);
      assert.equal(standard.text.split(TEXTE[sprache].gruss).length, 2);
    }
  }
  const de = mahnungsMail({ sprache: 'de', stufe: 3, firma: 'F', nummer: 'RE-1', datum: '2026-11-06', faellig: '2026-11-20', betraege: b, waehrung: 'EUR' });
  assert.equal(de.subject, 'Letzte Mahnung zur Rechnung RE-1');
  assert.match(de.text, /Sie/);
  assert.doesNotMatch(de.text, /\b(du|dein|dich)\b/i);
  // Mail kurz: Gesamtbetrag und letzte Mahnung, die Aufstellung mit Zinsen steht im angehängten PDF
  assert.match(de.text, /Gesamtbetrag von 1\d\d,\d\d\s€/);
  assert.match(de.text, /letzte Mahnung/);
  assert.doesNotMatch(de.text, /Verzugspauschale|Prozentpunkten/);
  assert.equal(mahnungsMail({ sprache: 'en', stufe: 1, firma: 'F', nummer: 'X', datum: '2026-11-06', faellig: '2026-11-20', betraege: b, waehrung: 'EUR' }).subject,
    'First reminder notice for invoice X');
  for (const t of Object.values(TEXTE)) assert.equal(t.titel.length, 3);
  const zeilen = betragsZeilen(b, 'EUR', 'de');
  assert.equal(zeilen.at(-1).fett, true);
  assert.match(zeilen.find((z) => z.label.startsWith('Verzugszinsen')).label, /10,52 % p\. a\. vom 08\.12\.2026 bis 31\.12\.2026/);
});

test('PDF: beginnt mit %PDF, deterministisch, Dateiname', async () => {
  const data = { ...sampleInvoice('2026-11-06'), customer: { ...sampleInvoice().customer, vatId: 'DE123456789' } };
  const b = mahnBetraege({ stufe: 2, betragCent: 168343, dueDate: '2026-11-20', stichtag: '2026-12-21', geschaeftskunde: true, einstellungen: E });
  const o = { data, settings: sampleSettings(), stufe: 2, sprache: 'de', datum: '2026-12-21', faellig: '2026-11-20', vorigeMahnung: '2026-12-07', betraege: b };
  const a = await mahnungPdf(o);
  const c = await mahnungPdf(o);
  assert.equal(a.pdf.subarray(0, 4).toString(), '%PDF');
  assert.ok(a.pdf.equals(c.pdf));
  assert.equal(a.dateiname, 'Mahnung-2-RE-2026-0001.pdf');
  assert.equal(mahnungDateiname('RE/2026 Ä', 1), 'Mahnung-1-RE_2026_A.pdf');
  for (const sprache of ['en', 'tr']) assert.equal((await mahnungPdf({ ...o, sprache, stufe: 3 })).pdf.subarray(0, 4).toString(), '%PDF');
});
