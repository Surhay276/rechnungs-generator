import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fehlendeAngaben, angabenFehler, startWerte, hinweisFuer, firmaFuerLage, FELDER, TEXTE } from '../web/js/fehlende-angaben.js';
import { checkInvoice, validateXRechnungFields, isError } from '../shared/validate.js';
import { sampleSettings, sampleInvoice } from '../shared/samples.mjs';

const ctx = { today: '2026-11-27' };
const inv = sampleInvoice();

/** Prüfmeldungen wie beim Export in app.js (currentIssues): PDF nur checkInvoice, E-Rechnung zusätzlich XRechnung. */
const exportFehler = (mode, settings) => {
  const issues = checkInvoice(inv, settings, ctx);
  if (mode === 'xml') for (const e of validateXRechnungFields(inv, settings, ctx)) if (!issues.some((x) => x.field === e.field && isError(x))) issues.push(e);
  return issues.filter(isError);
};
const mitFirma = (patch) => { const s = sampleSettings(); s.company = { ...s.company, ...patch }; return s; };
const lage = (mode, s) => fehlendeAngaben(exportFehler(mode, s), { mode, company: s.company });

test('Felder in fester Reihenfolge, PLZ und Ort nebeneinander', () => {
  assert.deepEqual(FELDER.map((f) => f.key), ['name', 'street', 'zip', 'city', 'steuer', 'ustid', 'email', 'phone', 'iban']);
});

test('PDF, nur die Steuernummer fehlt: genau ein Feld, Titel Rechnung', () => {
  const s = mitFirma({ taxId: '', vatId: '' });
  const l = lage('pdf', s);
  assert.deepEqual(l.felder, ['steuer']);
  assert.equal(l.art, 'rechnung');
  assert.equal(l.rest, false);
  assert.equal(l.nurUstId, false);
  assert.equal(TEXTE.titel[l.art], 'Für die Rechnung fehlt noch');
  assert.equal(hinweisFuer(l.felder), TEXTE.hinweis.rechnung);
  // Eingabe einer USt-IdNr. reicht, eine kaputte Steuernummer nicht
  assert.equal(angabenFehler(inv, s, ctx, { ...l, werte: { steuer: '' } }).get('steuer'), 'Bitte Steuernummer oder USt-IdNr. angeben.');
  assert.match(angabenFehler(inv, s, ctx, { ...l, werte: { steuer: '123' } }).get('steuer'), /Steuernummer hat 10, 11 oder 13 Ziffern/);
  assert.equal(angabenFehler(inv, s, ctx, { ...l, werte: { steuer: 'de 136 695 976' } }).size, 0);
});

test('E-Rechnung, Name und Telefon fehlen: beide Felder, Titel Rechnung, Hinweis für beides', () => {
  const s = mitFirma({ name: '', phone: '' });
  const l = lage('xml', s);
  assert.deepEqual(l.felder, ['name', 'phone']);
  assert.equal(l.art, 'rechnung');
  assert.equal(hinweisFuer(l.felder), TEXTE.hinweis.beides);
  const leer = angabenFehler(inv, s, ctx, { ...l, werte: { name: ' ', phone: '' } });
  assert.equal(leer.get('name'), 'Bitte Name oder Firma angeben.');
  assert.equal(leer.get('phone'), 'Für die E-Rechnung wird deine Telefonnummer benötigt.');
  assert.equal(angabenFehler(inv, s, ctx, { ...l, werte: { name: 'Max Mustermann', phone: '030 1234567' } }).size, 0);
  assert.equal(s.company.name, '', 'Einstellungen bleiben unverändert');
});

test('E-Rechnung, nur E-Mail, Telefon, IBAN fehlen: Titel E-Rechnung', () => {
  const l = lage('xml', mitFirma({ email: '', phone: '', iban: '' }));
  assert.deepEqual(l.felder, ['email', 'phone', 'iban']);
  assert.equal(l.art, 'erechnung');
  assert.equal(TEXTE.titel[l.art], 'Für die E-Rechnung fehlt noch');
  assert.equal(hinweisFuer(l.felder), TEXTE.hinweis.erechnung);
  // Beim PDF fehlen dieselben Angaben nicht
  assert.deepEqual(lage('pdf', mitFirma({ email: '', phone: '', iban: '' })).felder, []);
});

test('nichts fehlt: kein Fenster', () => {
  for (const mode of ['pdf', 'xml']) {
    const l = lage(mode, sampleSettings());
    assert.deepEqual(l.felder, []);
    assert.equal(l.rest, false);
  }
  assert.deepEqual(fehlendeAngaben().felder, []);
});

test('nur die Rechtsform fehlt: kein Fenster, Rest über die Einstellungen', () => {
  const l = lage('pdf', mitFirma({ name: 'Muster GmbH', legalForm: '' }));
  assert.deepEqual(l.felder, []);
  assert.equal(l.rest, true);
  const auch = lage('pdf', mitFirma({ name: 'Muster GmbH', legalForm: '', street: '' }));
  assert.deepEqual(auch.felder, ['street']);
  assert.equal(auch.rest, true);
});

test('fehlt nur der Ort, kommen PLZ und Ort zusammen; Kundenfehler und Warnungen zählen nicht', () => {
  const f = (field, level = 'error') => ({ field, message: 'x', level });
  assert.deepEqual(fehlendeAngaben([f('company.city'), f('customer.name'), f('items')]).felder, ['zip', 'city']);
  assert.deepEqual(fehlendeAngaben([f('company.email', 'warning'), f('customer.email')]).felder, []);
});

test('Steuernummer da, USt-IdNr. fehlt für die Steuerart: nur die USt-IdNr. abfragen, Steuernummer bleibt', () => {
  const company = { taxId: '12/345/67890', vatId: '' };
  const l = fehlendeAngaben([{ field: 'company.vatId', message: 'x' }], { company });
  assert.deepEqual(l.felder, ['steuer']);
  assert.equal(l.nurUstId, true);
  assert.equal(l.steuerAls, 'vatId');
  assert.equal(TEXTE[l.steuerName], 'Deine USt-IdNr.');
  assert.deepEqual(startWerte(company, l), { steuer: '' });
});

test('startWerte: vorbelegt aus den Firmendaten, Steuerfeld zeigt die vorhandene Kennung', () => {
  const company = { name: 'A', zip: '10115', city: '', vatId: 'DE136695976' };
  const l = fehlendeAngaben([{ field: 'company.city', message: 'x' }, { field: 'company.vatId', message: 'x' }], { company });
  assert.equal(l.steuerAls, 'vatId');
  assert.deepEqual(startWerte(company, l), { zip: '10115', city: '', steuer: 'DE136695976' });
});

test('Steuernummer falsch, USt-IdNr. gültig: ein Feld, es heißt „Deine Steuernummer“', () => {
  const s = mitFirma({ taxId: '123', vatId: 'DE136695976' });
  const l = lage('pdf', s);
  assert.deepEqual(l.felder, ['steuer']);
  assert.equal(l.zweiSteuerfelder, false);
  assert.equal(l.steuerAls, 'taxId');
  assert.equal(TEXTE[l.steuerName], 'Deine Steuernummer');
  assert.deepEqual(startWerte(s.company, l), { steuer: '123' });
  assert.equal(angabenFehler(inv, s, ctx, { ...l, werte: { steuer: '12/345/67890' } }).size, 0);
});

test('Steuernummer und USt-IdNr. beide falsch: zwei Felder, jedes mit eigenem Namen und eigenem Fehler', () => {
  const s = mitFirma({ taxId: '123', vatId: 'DE123' });
  const l = lage('pdf', s);
  assert.deepEqual(l.felder, ['steuer', 'ustid']);
  assert.equal(l.zweiSteuerfelder, true);
  assert.equal(l.nurUstId, false);
  assert.equal(TEXTE[l.steuerName], 'Deine Steuernummer');
  assert.deepEqual(startWerte(s.company, l), { steuer: '123', ustid: 'DE123' });
  // Zuerst beide falsch, dann nur die USt-IdNr. repariert: der Fehler bleibt bei der Steuernummer
  const beide = angabenFehler(inv, s, ctx, { ...l, werte: { steuer: '123', ustid: 'DE123' } });
  assert.match(beide.get('steuer'), /Steuernummer hat 10, 11 oder 13 Ziffern/);
  assert.ok(beide.get('ustid'));
  const halb = angabenFehler(inv, s, ctx, { ...l, werte: { steuer: '123', ustid: 'de 136 695 976' } });
  assert.deepEqual([...halb.keys()], ['steuer']);
  // Beide korrigiert, oder die falsche Steuernummer geleert: alles gut
  assert.equal(angabenFehler(inv, s, ctx, { ...l, werte: { steuer: '12/345/67890', ustid: 'DE136695976' } }).size, 0);
  assert.equal(angabenFehler(inv, s, ctx, { ...l, werte: { steuer: '', ustid: 'DE136695976' } }).size, 0);
  // Beide leer: eine von beiden muss bleiben, die Meldung steht an der Steuernummer
  assert.equal(angabenFehler(inv, s, ctx, { ...l, werte: { steuer: '', ustid: '' } }).get('steuer'), 'Bitte Steuernummer oder USt-IdNr. angeben.');
});

test('firmaFuerLage: bei zwei Steuerfeldern schreibt jedes Feld seine Kennung', () => {
  const company = { name: 'A', taxId: '123', vatId: 'DE123' };
  const zwei = { steuerAls: 'taxId', zweiSteuerfelder: true };
  assert.deepEqual(firmaFuerLage(company, { steuer: ' 12/345/67890 ', ustid: 'de 136.695.976' }, zwei),
    { name: 'A', taxId: '12/345/67890', vatId: 'DE136695976' });
  assert.deepEqual(firmaFuerLage(company, { steuer: '', ustid: 'DE136695976' }, zwei), { name: 'A', taxId: '', vatId: 'DE136695976' });
  assert.deepEqual(company, { name: 'A', taxId: '123', vatId: 'DE123' }, 'Eingabe bleibt unverändert');
  // Ein Feld wie bisher: Eingabe ersetzt die angezeigte Kennung
  assert.deepEqual(firmaFuerLage({ taxId: '123', vatId: '' }, { steuer: 'DE136695976' }, { steuerAls: 'taxId' }), { taxId: '', vatId: 'DE136695976' });
});

test('Steuernummer falsch und eigene USt-IdNr. fehlt für die Steuerart: zwei Felder', () => {
  const company = { taxId: '123', vatId: '' };
  const l = fehlendeAngaben([{ field: 'company.taxId', message: 'x' }, { field: 'company.vatId', message: 'y' }], { company });
  assert.deepEqual(l.felder, ['steuer', 'ustid']);
  assert.deepEqual(startWerte(company, l), { steuer: '123', ustid: '' });
});

test('USt-IdNr. allein gespeichert und falsch: ein Feld wie bisher', () => {
  const l = lage('pdf', mitFirma({ taxId: '', vatId: 'DE123' }));
  assert.deepEqual(l.felder, ['steuer']);
  assert.equal(l.steuerAls, 'vatId');
  assert.equal(TEXTE[l.steuerName], 'Steuernummer oder USt-IdNr.');
});
