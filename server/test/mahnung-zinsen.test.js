// Unit-Tests Verzugszinsen (Phase G, Teil 4). Alle Beispiele von Hand nachgerechnet:
// Zinsen = offen × Satz in Basispunkten × Tage / (365 × 10000), kaufmännisch auf Cent je Zinsabschnitt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASISZINS, basiszinsAm, basiszinsHinweis, verzugszinsen, rundeBig, kundenart, verzugsbeginn, satzText, halbjahrBeginn, naechstesHalbjahr,
  AUFSCHLAG_GESCHAEFT_BP, AUFSCHLAG_VERBRAUCHER_BP,
} from '../mahnung/zinsen.js';

test('Basiszinssatz-Tabelle laut Vertrag (Bundesbank)', () => {
  const soll = {
    '2023-01-01': 162, '2023-07-01': 312, '2024-01-01': 362, '2024-07-01': 337,
    '2025-01-01': 227, '2025-07-01': 127, '2026-01-01': 127, '2026-07-01': 152,
  };
  for (const [ab, bp] of Object.entries(soll)) assert.equal(BASISZINS.find((z) => z.ab === ab)?.bp, bp, ab);
  // jedes Halbjahr hat eine Zeile, aufsteigend
  for (let i = 1; i < BASISZINS.length; i++) assert.equal(BASISZINS[i].ab, naechstesHalbjahr(BASISZINS[i - 1].ab));
});

test('basiszinsAm: Halbjahr, letzter Wert, fehlendes Halbjahr', () => {
  assert.deepEqual(basiszinsAm('2026-06-30'), { bp: 127, fehlt: false });
  assert.deepEqual(basiszinsAm('2026-07-01'), { bp: 152, fehlt: false });
  assert.deepEqual(basiszinsAm('2026-12-31'), { bp: 152, fehlt: false });
  assert.deepEqual(basiszinsAm('2027-01-01'), { bp: 152, fehlt: true });
  assert.deepEqual(basiszinsAm('2024-03-15'), { bp: 362, fehlt: false });
  assert.equal(halbjahrBeginn('2026-06-30'), '2026-01-01');
  assert.equal(halbjahrBeginn('2026-07-01'), '2026-07-01');
});

test('kaufmännisch runden mit BigInt', () => {
  assert.equal(rundeBig(5n, 10n), 1n);
  assert.equal(rundeBig(14n, 10n), 1n);
  assert.equal(rundeBig(15n, 10n), 2n);
  assert.equal(rundeBig(-5n, 10n), -1n);
  assert.equal(rundeBig(4n, 10n), 0n);
});

test('Geschäftskunde über die Halbjahresgrenze 1.7.2026', () => {
  // 1.000,00 €, 21.06. bis 10.07.2026
  // 21.06. bis 30.06.: 10 Tage × 10,27 %: 100000 × 10 × 1027 / 3650000 = 281,37 → 281
  // 01.07. bis 10.07.: 10 Tage × 10,52 %: 100000 × 10 × 1052 / 3650000 = 288,22 → 288
  const z = verzugszinsen({ betragCent: 100000, von: '2026-06-21', bis: '2026-07-10', aufschlagBp: AUFSCHLAG_GESCHAEFT_BP });
  assert.equal(z.zinsenCents, 569);
  assert.equal(z.tage, 20);
  assert.equal(z.satzBp, 1052);
  assert.equal(z.satzFehlt, false);
  assert.deepEqual(z.perioden.map((p) => [p.von, p.bis, p.tage, p.satzBp, p.zinsenCents]), [
    ['2026-06-21', '2026-06-30', 10, 1027, 281],
    ['2026-07-01', '2026-07-10', 10, 1052, 288],
  ]);
});

test('Verbraucher: Basiszins + 5 Prozentpunkte', () => {
  // 627 bp: 100000 × 10 × 627 / 3650000 = 171,78 → 172; 652 bp: 178,63 → 179
  const z = verzugszinsen({ betragCent: 100000, von: '2026-06-21', bis: '2026-07-10', aufschlagBp: AUFSCHLAG_VERBRAUCHER_BP });
  assert.equal(z.zinsenCents, 351);
  assert.deepEqual(z.perioden.map((p) => p.satzBp), [627, 652]);
});

test('gleiche Sätze nebeneinander werden ein Abschnitt (2. Hj. 2025 und 1. Hj. 2026: je 1,27 %)', () => {
  // 01.12.2025 bis 31.01.2026 = 62 Tage × 10,27 %: 50000 × 62 × 1027 / 3650000 = 872,25 → 872
  const z = verzugszinsen({ betragCent: 50000, von: '2025-12-01', bis: '2026-01-31', aufschlagBp: 900 });
  assert.equal(z.perioden.length, 1);
  assert.equal(z.perioden[0].tage, 62);
  assert.equal(z.zinsenCents, 872);
});

test('Teilzahlung mindert den offenen Betrag ab ihrem Datum', () => {
  // 1.000,00 €, 01.07. bis 31.07.2026, am 11.07. kommen 400,00 €
  // 10 Tage × 100000 + 21 Tage × 60000 = 2260000; × 1052 / 3650000 = 651,38 → 651
  const z = verzugszinsen({
    betragCent: 100000, zahlungen: [{ datum: '2026-07-11', betragCent: 40000 }], von: '2026-07-01', bis: '2026-07-31', aufschlagBp: 900,
  });
  assert.equal(z.zinsenCents, 651);
  // Zahlung vor Verzugsbeginn zählt ganz
  const v = verzugszinsen({
    betragCent: 100000, zahlungen: [{ datum: '2026-06-15', betragCent: 40000 }], von: '2026-07-01', bis: '2026-07-31', aufschlagBp: 900,
  });
  // 31 × 60000 × 1052 / 3650000 = 536,02 → 536
  assert.equal(v.zinsenCents, 536);
  assert.equal(v.perioden[0].offenCents, 60000);
  // voll bezahlt: ab dem Zahltag keine Zinsen mehr: 10 × 100000 × 1052 / 3650000 = 288,22 → 288
  const b = verzugszinsen({
    betragCent: 100000, zahlungen: [{ datum: '2026-07-11', betragCent: 100000 }], von: '2026-07-01', bis: '2026-07-31', aufschlagBp: 900,
  });
  assert.equal(b.zinsenCents, 288);
});

test('Rundung: halber Cent wird aufgerundet (eigene Tabelle mit 10 % Satz)', () => {
  const tabelle = [{ ab: '2026-01-01', bp: 100 }];
  // 1825 × 1 × 1000 / 3650000 = 0,5 → 1
  assert.equal(verzugszinsen({ betragCent: 1825, von: '2026-03-01', bis: '2026-03-01', aufschlagBp: 900, tabelle }).zinsenCents, 1);
  // 5475 × 1 × 1000 / 3650000 = 1,5 → 2
  assert.equal(verzugszinsen({ betragCent: 5475, von: '2026-03-01', bis: '2026-03-01', aufschlagBp: 900, tabelle }).zinsenCents, 2);
  // 1824 → 0,4997 → 0
  assert.equal(verzugszinsen({ betragCent: 1824, von: '2026-03-01', bis: '2026-03-01', aufschlagBp: 900, tabelle }).zinsenCents, 0);
});

test('ganzes Jahr 2026 mit 365 Tagen (Tagesbasis 365)', () => {
  // 181 Tage × 10,27 %: 10000 × 181 × 1027 / 3650000 = 509,28 → 509
  // 184 Tage × 10,52 %: 10000 × 184 × 1052 / 3650000 = 530,32 → 530
  const z = verzugszinsen({ betragCent: 10000, von: '2026-01-01', bis: '2026-12-31', aufschlagBp: 900 });
  assert.equal(z.tage, 365);
  assert.equal(z.zinsenCents, 1039);
});

test('fehlendes Halbjahr: letzter Satz und Hinweis', () => {
  // 25.12.2026 bis 05.01.2027: 7 Tage bekannt, 5 Tage ohne Tabelle (weiter 1,52 %)
  const z = verzugszinsen({ betragCent: 100000, von: '2026-12-25', bis: '2027-01-05', aufschlagBp: 900 });
  assert.equal(z.satzFehlt, true);
  assert.equal(z.perioden.length, 2);
  assert.equal(z.perioden[1].satzFehlt, true);
  assert.equal(z.perioden[1].satzBp, 1052);
  // 7 × 100000 × 1052 / 3650000 = 201,75 → 202; 5 Tage: 144,11 → 144
  assert.equal(z.zinsenCents, 346);
});

test('keine Zinsen ohne Verzugsbeginn oder bei bis vor von', () => {
  assert.equal(verzugszinsen({ betragCent: 100000, von: null, bis: '2026-07-01', aufschlagBp: 900 }).zinsenCents, 0);
  assert.equal(verzugszinsen({ betragCent: 100000, von: '2026-07-02', bis: '2026-07-01', aufschlagBp: 900 }).perioden.length, 0);
});

test('Kundenart aus den Rechnungsdaten und Einstellung', () => {
  const r = (customer, items = []) => ({ customer, items });
  assert.deepEqual(kundenart(r({ name: 'Erika Muster' })), { geschaeftskunde: false, grund: 'keine_merkmale' });
  assert.equal(kundenart(r({ name: 'Erika Muster', vatId: 'DE123456789' })).grund, 'ust_id');
  assert.equal(kundenart(r({ name: 'Stadt Musterstadt', isPublic: true })).grund, 'oeffentlich');
  assert.equal(kundenart(r({ name: 'Amt', reference: '991-12345-67' })).grund, 'leitweg_id');
  assert.equal(kundenart(r({ name: 'Kunde' }, [{ taxType: 'AE' }])).grund, 'steuerart');
  for (const n of ['Beispiel Bäckerei GmbH', 'Kunde AG', 'Muster UG (haftungsbeschränkt)', 'Hans Meier e.K.', 'Sportverein e.V.', 'Acme Ltd.', 'Örnek Ltd. Şti.']) {
    assert.equal(kundenart(r({ name: n })).geschaeftskunde, true, n);
  }
  for (const n of ['Agnes Kagel', 'Gmbhausen Peter', 'Ute Sendler']) assert.equal(kundenart(r({ name: n })).geschaeftskunde, false, n);
  assert.deepEqual(kundenart(r({ name: 'Kunde AG' }), 'verbraucher'), { geschaeftskunde: false, grund: 'einstellung' });
  assert.deepEqual(kundenart(r({ name: 'Erika' }), 'unternehmen'), { geschaeftskunde: true, grund: 'einstellung' });
});

test('Verzugsbeginn: Geschäftskunde nach Mahnung oder 30 Tagen, Verbraucher nach erster Mahnung', () => {
  // Ohne Mahnung: 30 Tage nach Fälligkeit (§ 286 Abs. 3 BGB), erster Zinstag ist der 31. Tag
  assert.equal(verzugsbeginn({ geschaeftskunde: true, dueDate: '2026-11-20' }), '2026-12-21');
  // Mahnung früher: Tag danach
  assert.equal(verzugsbeginn({ geschaeftskunde: true, dueDate: '2026-11-20', ersteMahnungTag: '2026-12-07' }), '2026-12-08');
  // Mahnung später als 30 Tage: die 30 Tage gelten
  assert.equal(verzugsbeginn({ geschaeftskunde: true, dueDate: '2026-11-20', ersteMahnungTag: '2027-01-10' }), '2026-12-21');
  // Nie vor dem Tag nach der Fälligkeit (Mahnung vor Fälligkeit begründet keinen Verzug)
  assert.equal(verzugsbeginn({ geschaeftskunde: true, dueDate: '2026-11-20', ersteMahnungTag: '2026-11-10' }), '2026-11-21');
  assert.equal(verzugsbeginn({ geschaeftskunde: true, dueDate: null, ersteMahnungTag: '2026-12-07' }), null);
  assert.equal(verzugsbeginn({ geschaeftskunde: false, dueDate: '2026-11-20' }), null);
  assert.equal(verzugsbeginn({ geschaeftskunde: false, dueDate: '2026-11-20', ersteMahnungTag: '2026-12-07' }), '2026-12-08');
});

test('Satz als Text', () => {
  assert.equal(satzText(1052, 'de'), '10,52');
  assert.equal(satzText(1052, 'en'), '10.52');
  assert.equal(satzText(812), '8,12');
  assert.equal(satzText(-88), '-0,88');
});

test('basiszinsHinweis: Text nur, wenn das laufende Halbjahr fehlt', () => {
  const tabelle = [{ ab: '2026-01-01', bp: 127 }, { ab: '2026-07-01', bp: 152 }];
  assert.equal(basiszinsHinweis(new Date('2026-12-31T12:00:00Z'), tabelle), null);
  // 31.12. 23:30 UTC ist in Berlin schon der 1.1.
  assert.match(basiszinsHinweis(new Date('2026-12-31T23:30:00Z'), tabelle), /ab 2027-01-01/);
  assert.match(basiszinsHinweis(new Date('2027-03-01T12:00:00Z'), tabelle), /BASISZINS/);
});

test('Pflege-Hinweis: Basiszinssatz für heute (scheitert nicht)', (t) => {
  const hinweis = basiszinsHinweis();
  // Nur ein Hinweis in der Ausgabe: der Satz wird nie geraten, sondern nach der Bundesbank nachgetragen
  if (hinweis) t.diagnostic(`HINWEIS: ${hinweis}`);
  assert.ok(hinweis === null || typeof hinweis === 'string');
});
