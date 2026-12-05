// Fenster nach dem PDF: Text der E-Mail an den Kunden und mailto-Link (web/js/fertig-logik.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mailText, mailtoLink, sendeWeg } from '../web/js/fertig-logik.js';

test('E-Mail-Text: Nummer, Betrag, Fälligkeit, Absender', () => {
  const m = mailText({ nummer: 'RE-2026-0001', betrag: '1.190,00 €', faellig: '19.12.2026', firma: 'Muster GmbH' });
  assert.equal(m.betreff, 'Rechnung RE-2026-0001 von Muster GmbH');
  assert.match(m.text, /^Guten Tag,\n\nanbei erhalten Sie die Rechnung RE-2026-0001 über 1\.190,00 €\./);
  assert.match(m.text, /bis zum 19\.12\.2026\./);
  assert.match(m.text, /Muster GmbH$/);
  assert.doesNotMatch(m.text, /[–—]/);
  const s = mailText({ nummer: 'ST-1', betrag: '10,00 €', faellig: '1.1.2027', firma: '', storno: true });
  assert.equal(s.betreff, 'Stornorechnung ST-1');
  assert.doesNotMatch(s.text, /überweisen|über 10/);
});

test('mailto: Empfänger nur wenn gültig, Zeilenumbrüche als CRLF', () => {
  const m = { betreff: 'Rechnung 1', text: 'a\nb & c' };
  assert.equal(mailtoLink('kunde@firma.de', m), 'mailto:kunde@firma.de?subject=Rechnung%201&body=a%0D%0Ab%20%26%20c');
  assert.equal(mailtoLink('kaputt', m), 'mailto:?subject=Rechnung%201&body=a%0D%0Ab%20%26%20c');
  assert.equal(mailtoLink('a+b@firma.de', m).startsWith('mailto:a%2Bb@firma.de?'), true);
});

test('Senden: am Handy mit Teilen-Menü (PDF als Anhang), sonst E-Mail-Programm', () => {
  assert.equal(sendeWeg({ teilenMitDatei: true, mobil: true }), 'teilen');
  assert.equal(sendeWeg({ teilenMitDatei: true, mobil: false }), 'mail');
  assert.equal(sendeWeg({ teilenMitDatei: false, mobil: true }), 'mail');
});
