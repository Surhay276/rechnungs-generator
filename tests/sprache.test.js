// Sprachwahl der Konto-Seiten: reine Logik (konto/js/sprache-logik.js) und die Wörterbücher.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalisiere, uebersetze, uebersetzeMitRand, baueMuster, spracheAus, istSprache, SPRACHEN,
} from '../konto/js/sprache-logik.js';
import * as en from '../konto/js/sprache-en.js';
import * as tr from '../konto/js/sprache-tr.js';
import { sammle, IGNORIEREN } from '../scripts/sprache-texte.mjs';

const EN = { woerter: en.WOERTER, muster: en.MUSTER };
const TR = { woerter: tr.WOERTER, muster: tr.MUSTER };

test('normalisiere fasst Leerraum zusammen und trimmt', () => {
  assert.equal(normalisiere('  Rechnung \n\t schreiben  '), 'Rechnung schreiben');
  assert.equal(normalisiere(null), '');
});

test('Sprache aus dem Speicher: nur de, en, tr, sonst Deutsch', () => {
  assert.deepEqual(SPRACHEN, ['de', 'en', 'tr']);
  assert.equal(spracheAus('en'), 'en');
  assert.equal(spracheAus('tr'), 'tr');
  assert.equal(spracheAus('fr'), 'de');
  assert.equal(spracheAus(null), 'de');
  assert.equal(istSprache('EN'), false);
});

test('feste Texte werden gefunden, auch mit anderem Leerraum', () => {
  assert.equal(uebersetze('Rechnung schreiben', EN), 'Write invoice');
  assert.equal(uebersetze('  Rechnung\n   schreiben ', EN), 'Write invoice');
  assert.equal(uebersetze('Rechnung schreiben', TR), 'Fatura yaz');
  assert.equal(uebersetze('Angebot', EN), 'Quote');
  assert.equal(uebersetze('Angebot', TR), 'Teklif');
  assert.equal(uebersetze('Mahnung', TR), 'İhtar');
  assert.equal(uebersetze('Kleinunternehmer', EN), 'Small business');
});

test('unbekannte Texte bleiben unverändert (null)', () => {
  assert.equal(uebersetze('Müller GmbH', EN), null);
  assert.equal(uebersetze('', EN), null);
  assert.equal(uebersetze('Rechnung schreiben', null), null);
});

test('Rand bleibt erhalten', () => {
  assert.equal(uebersetzeMitRand('\n  Abbrechen  ', EN), '\n  Cancel  ');
  assert.equal(uebersetzeMitRand('Gibt es nicht', EN), null);
});

test('Muster mit Platzhaltern, Reihenfolge und verschachtelte Übersetzung', () => {
  assert.equal(uebersetze('Aktionen für Müller GmbH', EN), 'Actions for Müller GmbH');
  assert.equal(uebersetze('Aktionen für Müller GmbH', TR), 'Müller GmbH için işlemler');
  assert.equal(uebersetze('Schritt 2 von 3', EN), 'Step 2 of 3');
  assert.equal(uebersetze('Bezahlt im Dezember', EN), 'Paid in December');
  assert.equal(uebersetze('Bezahlt im Dezember', TR), 'Aralık ayında ödendi');
  assert.equal(uebersetze('2 von 3 diesen Monat', EN), '2 of 3 this month');
  assert.equal(uebersetze('Angebot AN-2026-001 gespeichert.', EN), 'Quote AN-2026-001 saved.');
});

test('Zahlen mit Einzahl und Mehrzahl', () => {
  assert.equal(uebersetze('1 Rechnung ist überfällig.', EN), '1 invoice is overdue.');
  assert.equal(uebersetze('3 Rechnungen sind überfällig.', EN), '3 invoices are overdue.');
  assert.equal(uebersetze('3 Rechnungen sind überfällig.', TR), '3 faturanın vadesi geçti.');
  assert.equal(uebersetze('5 Tage überfällig', EN), '5 days overdue');
  assert.equal(uebersetze('1 Entwurf offen', EN), '1 open draft');
  assert.equal(uebersetze('2 laufen · 1 pausiert', EN), '2 running · 1 paused');
  assert.equal(
    uebersetze('Du hast diesen Monat 3 Rechnungen in der Cloud erstellt. 2 Rechnungen und 1 Kunde bleiben sicher in deinem Browser.', EN),
    'You’ve created 3 invoices in the cloud this month. 2 invoices and 1 customer will stay safely in your browser.',
  );
});

test('baueMuster: spezifischere Muster zuerst, RegExp-Einträge vorn', () => {
  const m = baueMuster([['{} gespeichert.', 'A'], ['Angebot {} gespeichert.', 'B'], [/^x$/, 'C']]);
  assert.equal(m[0].re.source, '^x$');
  assert.match('Angebot 1 gespeichert.', m[1].re);
  assert.equal(uebersetze('Angebot 1 gespeichert.', { woerter: {}, muster: [['{} gespeichert.', 'A {1}'], ['Angebot {} gespeichert.', 'B {1}']] }), 'B 1');
});

test('Vollständigkeit: jeder englische Schlüssel steht auch im türkischen Wörterbuch und umgekehrt', () => {
  const fehltTr = Object.keys(en.WOERTER).filter((k) => !Object.hasOwn(tr.WOERTER, k));
  const fehltEn = Object.keys(tr.WOERTER).filter((k) => !Object.hasOwn(en.WOERTER, k));
  assert.deepEqual(fehltTr, []);
  assert.deepEqual(fehltEn, []);
  const quelle = (l) => l.map(([q]) => String(q));
  assert.deepEqual(quelle(en.MUSTER), quelle(tr.MUSTER));
});

test('Wörterbücher: Schlüssel normalisiert, keine leeren Übersetzungen, Platzhalter passen', () => {
  for (const [name, wb] of [['en', en], ['tr', tr]]) {
    for (const [k, v] of Object.entries(wb.WOERTER)) {
      assert.equal(k, normalisiere(k), `${name}: Schlüssel nicht normalisiert: ${k}`);
      assert.ok(v.trim(), `${name}: leer: ${k}`);
      assert.ok(!k.includes('{}'), `${name}: Platzhalter in WOERTER: ${k}`);
    }
    for (const [q, z] of wb.MUSTER) {
      if (q instanceof RegExp) continue;
      const n = q.split('{}').length - 1;
      const genutzt = [...z.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]));
      assert.ok(n > 0 && genutzt.every((i) => i >= 1 && i <= n), `${name}: Platzhalter passen nicht: ${q} -> ${z}`);
    }
  }
});

test('keine Gedankenstriche im Deutschen, Fachbegriffe im Englischen', () => {
  assert.equal(uebersetze('Ich bin Kleinunternehmer', EN), 'I’m a small business (§ 19 UStG)');
  assert.equal(uebersetze('Ich bin Kleinunternehmer', TR), 'Küçük işletmeyim (§ 19 UStG)');
  assert.equal(uebersetze('Mahnung senden', EN), 'Send dunning notice');
});

test('alle gesammelten Texte der Konto-Seiten sind abgedeckt (feste Texte und Muster)', () => {
  const offen = [];
  for (const t of sammle().keys()) {
    if (IGNORIEREN.has(t)) continue;
    const probe = t.replace(/\{\}/g, '7');
    if (uebersetze(probe, EN) == null && uebersetze(t, EN) == null) offen.push(t);
  }
  assert.deepEqual(offen, [], `Ohne Übersetzung (node scripts/sprache-texte.mjs --fehlend): ${offen.length}`);
});

test('Ländernamen kommen aus Intl.DisplayNames', async () => {
  const { laenderWoerter } = await import('../konto/js/sprache-logik.js');
  const en2 = laenderWoerter('en');
  assert.equal(en2['Österreich'], 'Austria');
  assert.equal(en2.Deutschland, 'Germany');
  assert.equal(laenderWoerter('tr')['Österreich'], 'Avusturya');
  assert.deepEqual(laenderWoerter('en', null), {});
});
