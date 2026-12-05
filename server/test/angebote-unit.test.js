// Unit-Tests für Angebote ohne Datenbank: Ansicht, PDF, E-Mail-Vorlagen, Adressprüfung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { angebotView, angebotPdf, gueltigBis, angebotDateiname, SCHLUSSSATZ } from '../angebote/pdf.js';
import { angebotMail, angebotVorlageText } from '../angebote/vorlagen.js';
import { emailPruefen } from '../angebote/email.js';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';

const angebot = () => ({ ...sampleInvoice(), number: 'AN-2026-001' });

test('Ansicht: Angebot statt Rechnung, keine Zahlung, kein GiroCode, keine Fälligkeit', () => {
  const v = angebotView(angebot(), sampleSettings());
  assert.equal(v.title, 'Angebot');
  const labels = v.meta.map(([l]) => l);
  assert.deepEqual(labels.slice(0, 3), ['Angebotsnummer', 'Angebotsdatum', 'Gültig bis']);
  assert.ok(!labels.includes('Fällig am'));
  assert.ok(!labels.some((l) => /Rechnung/.test(l)));
  assert.deepEqual(v.meta[2], ['Gültig bis', '27.12.2026']);
  assert.deepEqual(v.payTexts, []);
  assert.equal(v.qr, null);
  assert.equal(v.sums.at(-1).label, 'Angebotssumme');
  assert.ok(v.note.startsWith(SCHLUSSSATZ));
  assert.ok(!JSON.stringify(v).includes('überweisen'));
  assert.ok(!JSON.stringify(v).includes('Rechnungsbetrag'));
});

test('Gültig bis: eigenes Datum oder +30 Tage', () => {
  assert.equal(gueltigBis({ date: '2026-12-01' }), '2026-12-31');
  assert.equal(gueltigBis({ date: '2026-12-01', offerValidUntil: '2027-01-15' }), '2027-01-15');
  assert.equal(gueltigBis({}), null);
  const v = angebotView({ ...angebot(), offerValidUntil: '2027-02-01', offerIntro: 'Gerne bieten wir an:', offerNote: 'Bis bald.' }, sampleSettings());
  assert.deepEqual(v.meta[2], ['Gültig bis', '01.02.2027']);
  assert.equal(v.intro, 'Gerne bieten wir an:');
  assert.equal(v.note, 'Bis bald.');
});

test('PDF ohne E-Rechnung, Dateiname', async () => {
  const { pdf, dateiname } = await angebotPdf(angebot(), sampleSettings());
  assert.ok(Buffer.isBuffer(pdf));
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(!pdf.includes('factur-x'));
  assert.equal(dateiname, 'Angebot-AN-2026-001.pdf');
  assert.equal(angebotDateiname('AN/ä 1'), 'Angebot-AN_a_1.pdf');
  assert.equal(angebotDateiname(''), 'Angebot-ohne-Nummer.pdf');
});

test('E-Mail-Vorlagen: Sie-Ton, escaped, drei Sprachen, keine Gedankenstriche', () => {
  const v = { firma: 'Muster <GmbH>', nummer: 'AN-1', datum: '01.12.2026', gueltigBis: '31.12.2026', betrag: '119,00 €' };
  const de = angebotMail(v);
  assert.equal(de.subject, 'Angebot AN-1 von Muster <GmbH>');
  // Kurzer Satz ohne Technik (Texte vereinfacht)
  assert.match(de.text, /unser Angebot AN-1 vom 01\.12\.2026 über 119,00 € finden Sie im Anhang\. Es gilt bis zum 31\.12\.2026\./);
  assert.ok(de.html.includes('Muster &lt;GmbH&gt;'));
  assert.ok(!de.html.includes('<GmbH>'));
  for (const sprache of ['de', 'en', 'tr']) {
    const m = angebotMail({ ...v, sprache });
    assert.ok(!/[–—]/.test(m.text + m.subject), sprache);
  }
  const eigen = angebotMail({ ...v, nachricht: 'Hallo Frau Muster,\n\nwie besprochen.', betreff: 'Ihr Angebot\r\nBcc: x' });
  assert.equal(eigen.subject, 'Ihr Angebot Bcc: x');
  // Eigener Text ersetzt alles: kein zweiter Gruß
  assert.match(eigen.text, /^Hallo Frau Muster,\n\nwie besprochen\.\n$/);
  // Vorlage im Dialog ergibt unverändert gesendet dieselbe Mail wie ohne eigene Nachricht
  const vorlageText = angebotVorlageText(v);
  assert.match(vorlageText, /Mit freundlichen Grüßen\nMuster <GmbH>$/);
  assert.equal(angebotMail({ ...v, nachricht: vorlageText }).text, de.text);
});

test('Adressprüfung', () => {
  assert.equal(emailPruefen(' kunde@beispiel.de '), 'kunde@beispiel.de');
  for (const falsch of ['a@b', 'a b@c.de', 'a@b.de,c@d.de', 'x@y.de\r\nBcc: z@z.de', '<a@b.de>', 'a@@b.de', 'a@-b.de', '.a@b.de', 'a@b.d3', 42, null]) {
    assert.equal(emailPruefen(falsch), null, String(falsch));
  }
});

// ---------- Angebot im Editor (konto/js/angebot-ansicht.js) ----------
const A = await import('../../konto/js/angebot-ansicht.js');

test('Editor-Vorschau nutzt dieselbe Ansicht wie das Angebots-PDF', async () => {
  const P = await import('../angebote/pdf.js');
  assert.equal(P.angebotView, A.angebotView);
  assert.equal(P.gueltigBis, A.gueltigBis);
});

test('Angebot: Vorgabetexte der Rechnung werden zum Angebotstext', () => {
  const s = sampleSettings();
  const vorgabe = { ...angebot(), intro: 'Sehr geehrte Damen und Herren,\nhiermit stelle ich Ihnen folgende Leistungen in Rechnung:', note: 'Vielen Dank für Ihren Auftrag.\n\nMit freundlichen Grüßen' };
  const v = A.angebotView(vorgabe, s);
  assert.equal(v.intro, A.ANGEBOT_EINLEITUNG);
  assert.equal(v.note, `${A.SCHLUSSSATZ}\n\nMit freundlichen Grüßen`);
  assert.ok(!/in Rechnung|Rechnungs/.test(JSON.stringify([v.title, v.meta, v.intro, v.sums, v.note])));
  // Beispieltext aus shared/samples.mjs ebenso, eigener Text bleibt
  assert.equal(A.angebotView(angebot(), s).intro, A.ANGEBOT_EINLEITUNG);
  assert.equal(A.angebotView({ ...angebot(), intro: 'Hallo Anna,' }, s).intro, 'Hallo Anna,');
  assert.equal(A.angebotView({ ...angebot(), note: 'Bis Freitag.' }, s).note, `${A.SCHLUSSSATZ}\n\nBis Freitag.`);
});

test('Angebot im Editor: Titel, Speicherzeile, Knopf, Beschriftungen', () => {
  assert.deepEqual(A.angebotTitel('AN-2026-003'), { praefix: 'Angebot ', nummer: 'AN-2026-003' });
  assert.deepEqual(A.angebotTitel(''), { praefix: '', nummer: 'Neues Angebot' });
  assert.equal(A.angebotSpeicherzeile('Entwurf · gespeichert um 01:44'), 'Angebot · gespeichert um 01:44');
  assert.equal(A.angebotSpeicherzeile('Entwurf · wird automatisch gespeichert'), 'Angebot · wird automatisch gespeichert');
  assert.equal(A.angebotSpeicherzeile('Speichern nicht möglich'), 'Speichern nicht möglich');
  assert.equal(A.angebotKnopf('PDF exportieren'), 'Angebot als PDF');
  assert.equal(A.angebotKnopf('Weiter'), null);
  assert.equal(A.angebotBeschriftung('Rechnungsdetails', 'Rechnungsdetails', 'Angebotsdetails'), 'Angebotsdetails');
  assert.equal(A.angebotBeschriftung('Kunde', 'Rechnungsdetails', 'Angebotsdetails'), null);
  assert.equal(A.angebotBeschriftung('Angebotsdetails', 'Rechnungsdetails', 'Angebotsdetails'), null);
  assert.equal(A.angebotBeschriftung('irgendwas', null, 'Neu'), 'Neu');
  for (const [, , neu] of A.ANGEBOT_BESCHRIFTUNGEN) {
    assert.ok(!/(^|[^-])Rechnung/.test(neu), neu);
    assert.ok(!/[–—]/.test(neu), neu);
  }
});
