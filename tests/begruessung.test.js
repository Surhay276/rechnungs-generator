// Begrüßung nach Tageszeit und Wochentag (shared/begruessung.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  begruessung, begruessungFuer, tageszeit, tagesZufall, vornameAus, VARIANTEN, BESONDERE,
} from '../shared/begruessung.js';

const DI = 2; // Dienstag: keine besonderen Grüße

test('Tageszeiten: Grenzen jeder Stunde', () => {
  const erwartet = [
    'nacht', 'nacht', 'nacht', 'nacht', 'nacht',
    'morgen', 'morgen', 'morgen', 'morgen', 'morgen', 'morgen',
    'mittag', 'mittag', 'mittag',
    'nachmittag', 'nachmittag', 'nachmittag', 'nachmittag',
    'abend', 'abend', 'abend', 'abend', 'abend',
    'nacht',
  ];
  assert.deepEqual(Array.from({ length: 24 }, (_, h) => tageszeit(h)), erwartet);
  assert.equal(tageszeit(24), 'tag');
  assert.equal(tageszeit(undefined), 'tag');
  assert.equal(begruessung({ stunde: 'x' }), 'Hallo');
});

test('Jede Stunde ergibt eine Variante ihrer Tageszeit', () => {
  for (let h = 0; h < 24; h += 1) {
    for (let z = 0; z < 6; z += 1) {
      assert.ok(VARIANTEN[tageszeit(h)].includes(begruessung({ stunde: h, wochentag: DI, zufall: z })), `${h} Uhr, ${z}`);
    }
  }
});

test('Varianten je Tageszeit über zufall', () => {
  assert.equal(begruessung({ stunde: 7, wochentag: DI, zufall: 0 }), 'Guten Morgen');
  assert.equal(begruessung({ stunde: 7, wochentag: DI, zufall: 1 }), 'Einen schönen Morgen');
  assert.equal(begruessung({ stunde: 7, wochentag: DI, zufall: 2 }), 'Frisch in den Tag');
  assert.equal(begruessung({ stunde: 12, wochentag: DI, zufall: 0 }), 'Mahlzeit');
  assert.equal(begruessung({ stunde: 12, wochentag: DI, zufall: 1 }), 'Schönen Mittag');
  assert.equal(begruessung({ stunde: 15, wochentag: DI, zufall: 0 }), 'Schönen Nachmittag');
  assert.equal(begruessung({ stunde: 20, wochentag: DI, zufall: 0 }), 'Guten Abend');
  assert.equal(begruessung({ stunde: 20, wochentag: DI, zufall: 2 }), 'Noch fleißig?');
  assert.equal(begruessung({ stunde: 2, wochentag: DI, zufall: 0 }), 'Hallo Nachteule');
  assert.equal(begruessung({ stunde: 23, wochentag: DI, zufall: 1 }), 'Noch wach?');
  // Ohne zufall die erste Variante, negative und krumme Werte bleiben im Bereich
  assert.equal(begruessung({ stunde: 9, wochentag: DI }), 'Guten Morgen');
  assert.equal(begruessung({ stunde: 9, wochentag: DI, zufall: -4.7 }), 'Einen schönen Morgen');
});

test('Wochentage: Montag morgens, Freitag nachmittags, Wochenende tagsüber', () => {
  assert.equal(begruessung({ stunde: 8, wochentag: 1, zufall: 2 }), BESONDERE.wochenstart);
  assert.equal(begruessung({ stunde: 12, wochentag: 1 }), 'Mahlzeit');
  assert.equal(begruessung({ stunde: 16, wochentag: 5, zufall: 1 }), 'Fast Wochenende');
  assert.equal(begruessung({ stunde: 9, wochentag: 5 }), 'Guten Morgen');
  for (const tag of [0, 6]) {
    for (const h of [5, 10, 12, 17]) assert.equal(begruessung({ stunde: h, wochentag: tag }), 'Schönes Wochenende');
    assert.equal(begruessung({ stunde: 20, wochentag: tag }), 'Guten Abend');
    assert.equal(begruessung({ stunde: 1, wochentag: tag }), 'Hallo Nachteule');
  }
  // Mittwoch ohne Besonderes
  for (let h = 0; h < 24; h += 1) {
    assert.ok(!Object.values(BESONDERE).includes(begruessung({ stunde: h, wochentag: 3, zufall: h })));
  }
});

test('Mit Vorname: nach Komma, bei Fragen vor dem Fragezeichen', () => {
  assert.equal(begruessung({ stunde: 7, wochentag: DI, vorname: 'Max' }), 'Guten Morgen, Max');
  assert.equal(begruessung({ stunde: 23, wochentag: DI, vorname: 'Max', zufall: 1 }), 'Noch wach, Max?');
  assert.equal(begruessung({ stunde: 8, wochentag: 1, vorname: ' Anna ' }), 'Guten Start in die Woche, Anna');
  assert.equal(begruessung({ stunde: 7, wochentag: DI, vorname: '   ' }), 'Guten Morgen');
  assert.equal(begruessung({ stunde: 99, vorname: 'Max' }), 'Hallo, Max');
});

test('Variante bleibt über den Tag gleich und wechselt über die Tage', () => {
  const frueh = new Date(2026, 11, 8, 0, 5);
  const spaet = new Date(2026, 11, 8, 23, 55);
  assert.equal(tagesZufall(frueh), tagesZufall(spaet));
  assert.equal(begruessungFuer(new Date(2026, 11, 8, 7, 0)), begruessungFuer(new Date(2026, 11, 8, 9, 59)));
  const texte = new Set();
  for (let t = 1; t <= 30; t += 1) texte.add(begruessungFuer(new Date(2026, 8, t, 20, 0)));
  // Wochenenden abends haben die Abend-Varianten, alle drei kommen in einem Monat vor
  assert.deepEqual([...texte].sort(), [...VARIANTEN.abend].sort());
  assert.ok(Number.isInteger(tagesZufall(new Date())) && tagesZufall(new Date()) >= 0);
  assert.equal(tagesZufall('kaputt'), 0);
});

test('begruessungFuer nutzt Ortszeit und Wochentag', () => {
  assert.equal(begruessungFuer(new Date(2026, 11, 7, 8, 0)), 'Guten Start in die Woche'); // Montag
  assert.equal(begruessungFuer(new Date(2026, 11, 11, 15, 0), 'Max'), 'Fast Wochenende, Max'); // Freitag
  assert.equal(begruessungFuer(new Date(2026, 11, 5, 11, 0)), 'Schönes Wochenende'); // Samstag
  assert.ok(VARIANTEN.nacht.includes(begruessungFuer(new Date(2026, 11, 9, 3, 0))));
});

test('Vorname nur aus eindeutigem Personennamen', () => {
  assert.equal(vornameAus('Max Mustermann'), 'Max');
  assert.equal(vornameAus('  Anna-Lena   Schmidt '), 'Anna-Lena');
  assert.equal(vornameAus('Zoë Müller-Lüdenscheidt'), 'Zoë');
  for (const kein of ['', null, undefined, 'Max', 'Herr Müller', 'Frau Dr. Schmidt', 'Dr. Max Muster', 'Buchhaltung Team',
    'Team Vertrieb', 'max mustermann', 'MAX MUSTERMANN', 'Muster GmbH 2', 'info@muster.de x', 'M. Muster', 'A B C D E']) {
    assert.equal(vornameAus(kein), '', String(kein));
  }
});

test('Texte: kurz, ohne Gedankenstriche und ohne Emoji', () => {
  const alle = [...Object.values(VARIANTEN).flat(), ...Object.values(BESONDERE), 'Hallo'];
  for (const t of alle) {
    assert.doesNotMatch(t, /[–—]| - /);
    assert.doesNotMatch(t, /\p{Extended_Pictographic}/u);
    assert.ok(t.length <= 26, t);
  }
});
