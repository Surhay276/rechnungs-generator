// Reine Logik der Nachrichtenvorlagen (konto/js/nachrichtenvorlagen-logik.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  einsetzen, zuPlatzhaltern, platzhalterIn, nameAus, vorlageAusFeldern, nachrichtGeaendert, sortiert, vorschau,
  PLATZHALTER, MAX_NAME,
} from '../../konto/js/nachrichtenvorlagen-logik.js';

const werte = {
  nummer: 'RE-2026-012', kunde: 'Muster GmbH', betrag: '1.190,00 €', faellig: '15.12.2026', firma: 'Muster',
};

test('Platzhalter: feste Liste', () => {
  assert.deepEqual([...PLATZHALTER], ['nummer', 'kunde', 'betrag', 'faellig', 'firma']);
});

test('einsetzen: alle Platzhalter, mehrfach, unbekannte bleiben', () => {
  const t = 'Rechnung {nummer} für {kunde}: {betrag} bis {faellig}. {nummer} {unbekannt} Gruß {firma}';
  assert.equal(einsetzen(t, werte),
    'Rechnung RE-2026-012 für Muster GmbH: 1.190,00 € bis 15.12.2026. RE-2026-012 {unbekannt} Gruß Muster');
});

test('einsetzen: fehlender Wert lässt den Platzhalter stehen', () => {
  assert.equal(einsetzen('Fällig am {faellig}', { faellig: '' }), 'Fällig am {faellig}');
  assert.equal(einsetzen('Fällig am {faellig}', {}), 'Fällig am {faellig}');
  assert.equal(einsetzen(null, werte), '');
  // Sonderzeichen im Wert werden nicht als Ersetzungsmuster gelesen
  assert.equal(einsetzen('{kunde}', { kunde: 'A $& B $1' }), 'A $& B $1');
});

test('zuPlatzhaltern: konkrete Werte zurück, längere zuerst', () => {
  const t = 'Hallo Muster GmbH, anbei Rechnung RE-2026-012 über 1.190,00 €, fällig am 15.12.2026. Viele Grüße, Muster';
  assert.equal(zuPlatzhaltern(t, werte),
    'Hallo {kunde}, anbei Rechnung {nummer} über {betrag}, fällig am {faellig}. Viele Grüße, {firma}');
});

test('zuPlatzhaltern: nur ganze Wörter, keine Treffer in längeren Zahlen oder Wörtern', () => {
  assert.equal(zuPlatzhaltern('Nr. 12 aus 2012 und 120', { nummer: '12' }), 'Nr. {nummer} aus 2012 und 120');
  assert.equal(zuPlatzhaltern('Mustermann und Muster.', { firma: 'Muster' }), 'Mustermann und {firma}.');
  // zu kurze Werte nicht
  assert.equal(zuPlatzhaltern('A und B', { kunde: 'A' }), 'A und B');
  // Regex-Zeichen im Wert
  assert.equal(zuPlatzhaltern('Summe 5 € (netto)', { betrag: '5 € (netto)' }), 'Summe {betrag}');
});

test('zuPlatzhaltern und einsetzen sind umkehrbar', () => {
  const vorlage = 'Rechnung {nummer} an {kunde} über {betrag}, fällig {faellig}. {firma}';
  assert.equal(zuPlatzhaltern(einsetzen(vorlage, werte), werte), vorlage);
});

test('zuPlatzhaltern: gleiche Werte gehen an den ersten Platzhalter', () => {
  assert.equal(zuPlatzhaltern('Muster AG an Muster AG', { kunde: 'Muster AG', firma: 'Muster AG' }), '{kunde} an {kunde}');
});

test('platzhalterIn', () => {
  assert.deepEqual(platzhalterIn('{firma} {nummer} {x}'), ['nummer', 'firma']);
  assert.deepEqual(platzhalterIn(''), []);
});

test('nameAus: leer, zu lang, doppelt (ohne Groß und Klein), Leerraum', () => {
  assert.ok(nameAus('  ').fehler);
  assert.ok(nameAus('x'.repeat(MAX_NAME + 1)).fehler);
  assert.equal(nameAus('x'.repeat(MAX_NAME)).name.length, MAX_NAME);
  assert.equal(nameAus('Standard', [{ name: 'standard' }]).fehler, 'Den Namen gibt es schon.');
  assert.deepEqual(nameAus('  Erste   Mahnung '), { name: 'Erste Mahnung' });
});

test('vorlageAusFeldern: Platzhalter, getrimmt, Zeilenenden vereinheitlicht', () => {
  const v = vorlageAusFeldern({ betreff: ' Rechnung RE-2026-012 ', nachricht: 'Hallo Muster GmbH,\r\n\r\nDanke.\r\n' }, werte);
  assert.deepEqual(v, { betreff: 'Rechnung {nummer}', nachricht: 'Hallo {kunde},\n\nDanke.' });
});

test('nachrichtGeaendert', () => {
  assert.equal(nachrichtGeaendert('Hallo\r\n', 'Hallo'), false);
  assert.equal(nachrichtGeaendert('Hallo!', 'Hallo'), true);
});

test('sortiert und vorschau', () => {
  assert.deepEqual(sortiert([{ name: 'b' }, { name: 'Äpfel' }, { name: 'a' }]).map((v) => v.name), ['a', 'Äpfel', 'b']);
  assert.deepEqual(sortiert(null), []);
  assert.equal(vorschau({ betreff: 'Rechnung {nummer}', nachricht: 'x' }, werte), 'Rechnung RE-2026-012');
  assert.equal(vorschau({ betreff: '', nachricht: 'Erste Zeile\nZweite' }, werte), 'Erste Zeile');
  assert.equal(vorschau({ betreff: 'x'.repeat(80) }, {}, 10), `${'x'.repeat(9)}…`);
});
