import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  kennzahlen, letzte, istLeer, statusSatz, hatInhalt, entwuerfeInfo, STATUS_TEXT, neuerWeg, ohneNeu, leererEntwurf as istFrisch,
  ersteSchritte, ersteSchritteAus, schritteZaehler, schritteSatz, ERSTE_SCHRITTE,
} from '../web/js/start-logik.js';

// Rechnung mit einer Leistung: 1 × 100,00 € netto, 19 % → 119,00 €
const rechnung = (over = {}) => ({
  id: over.id ?? `r-${Math.random().toString(36).slice(2, 8)}`,
  number: 'RE-1',
  kind: 'invoice',
  status: 'erstellt',
  date: '2026-12-03',
  paymentDays: 14,
  dueDate: '',
  currency: 'EUR',
  pricesGross: false,
  customer: { name: 'Kunde GmbH' },
  items: [{ description: 'Arbeit', quantity: '1', unit: 'H87', unitPrice: '100', taxType: 'S19', discount: null }],
  discount: { type: 'amount', value: '' },
  prepayments: [],
  updatedAt: 1,
  ...over,
});
const leererEntwurf = () => rechnung({ status: 'entwurf', customer: { name: '' }, items: [{ description: '', unitPrice: '', quantity: '1', taxType: 'S19' }] });
const HEUTE = '2026-12-05';
const NULL = { anzahl: 0, summe: 0, andere: 0 };

test('leerer Start: nur ein leerer Entwurf', () => {
  const list = [leererEntwurf()];
  assert.equal(istLeer(list), true);
  const z = kennzahlen(list, HEUTE);
  assert.deepEqual(z, { monat: NULL, jahr: NULL, entwuerfe: 0 });
  assert.deepEqual(letzte(list), []);
  assert.equal(statusSatz(z, true), 'Schreib deine erste Rechnung in 5 Minuten.');
  // Angemeldet: keine Aufforderung zur „ersten“ Rechnung
  assert.equal(statusSatz(z, true, true), 'Leg hier eine neue Rechnung an.');
  assert.equal(entwuerfeInfo(0), 'Alles erledigt');
});

test('Entwürfe mit Inhalt zählen nicht in Summen, erscheinen aber in der Liste', () => {
  const list = [rechnung({ status: 'entwurf', updatedAt: 5 })];
  assert.equal(hatInhalt(list[0]), true);
  assert.equal(istLeer(list), false);
  const z = kennzahlen(list, HEUTE);
  assert.equal(z.monat.anzahl, 0);
  assert.equal(z.jahr.anzahl, 0);
  assert.equal(z.entwuerfe, 1);
  assert.equal(entwuerfeInfo(1), 'noch nicht fertig');
  const [row] = letzte(list);
  assert.equal(row.nummer, 'Entwurf');
  assert.equal(row.status, 'entwurf');
  assert.equal(statusSatz(z, false), 'Diesen Monat noch keine Rechnung.');
});

test('Monat und Jahr in Cent, ohne Zahlstatus', () => {
  const list = [
    rechnung({ number: 'RE-1', date: '2026-12-01' }),
    rechnung({ number: 'RE-2', date: '2026-01-15' }), // altes Zahlungsziel: trotzdem nur „Erstellt“
    rechnung({ number: 'RE-3', date: '2025-12-20' }), // Vorjahr: zählt nirgends
  ];
  const z = kennzahlen(list, HEUTE);
  assert.deepEqual(z.monat, { anzahl: 1, summe: 11900, andere: 0 });
  assert.deepEqual(z.jahr, { anzahl: 2, summe: 23800, andere: 0 });
  assert.equal(statusSatz(z, false), 'Diesen Monat hast du 1 Rechnung erstellt.');
  assert.deepEqual(letzte(list).map((r) => r.status), ['erstellt', 'erstellt', 'erstellt']);
  assert.deepEqual(Object.keys(STATUS_TEXT).sort(), ['entwurf', 'erstellt', 'storniert']);
});

test('Statussatz: Mehrzahl', () => {
  const z = kennzahlen([rechnung(), rechnung()], HEUTE);
  assert.equal(statusSatz(z, false), 'Diesen Monat hast du 2 Rechnungen erstellt.');
});

test('Monats- und Jahresgrenze', () => {
  const z = kennzahlen([rechnung({ date: '2026-11-30' }), rechnung({ date: '2026-12-01' })], HEUTE);
  assert.equal(z.monat.anzahl, 1);
  assert.equal(z.monat.summe, 11900);
  assert.equal(z.jahr.anzahl, 2);
  const jan = kennzahlen([rechnung({ date: '2026-12-31' })], '2027-01-01');
  assert.equal(jan.monat.anzahl, 0);
  assert.equal(jan.jahr.anzahl, 0);
  assert.equal(statusSatz(jan, false), 'Diesen Monat noch keine Rechnung.');
});

test('Storno: stornierte Rechnung und Stornorechnung fließen nicht in Summen', () => {
  const original = rechnung({ number: 'RE-1', date: '2026-11-01', updatedAt: 1 });
  const storno = rechnung({ number: 'RE-2', kind: 'storno', reference: { number: 'RE-1', date: '2026-11-01' }, updatedAt: 2 });
  const z = kennzahlen([original, storno], HEUTE);
  assert.equal(z.monat.anzahl, 0);
  assert.equal(z.jahr.anzahl, 0);
  const rows = letzte([original, storno]);
  assert.equal(rows[0].betrag, -11900);
  assert.equal(rows[0].status, 'erstellt');
  assert.equal(rows[1].status, 'storniert');
  assert.equal(rows[1].statusText, 'Storniert');
});

test('Storno-Entwurf storniert noch nicht', () => {
  const original = rechnung({ number: 'RE-1', date: '2026-11-01' });
  const entwurf = rechnung({ number: 'RE-2', kind: 'storno', status: 'entwurf', reference: { number: 'RE-1' } });
  const z = kennzahlen([original, entwurf], HEUTE);
  assert.equal(z.jahr.anzahl, 1);
  assert.equal(letzte([original, entwurf]).find((r) => r.nummer === 'RE-1').status, 'erstellt');
});

test('andere Währung: mitgezählt, aber nicht summiert', () => {
  const z = kennzahlen([rechnung(), rechnung({ currency: 'USD' })], HEUTE);
  assert.deepEqual(z.monat, { anzahl: 2, summe: 11900, andere: 1 });
  assert.deepEqual(z.jahr, { anzahl: 2, summe: 11900, andere: 1 });
});

test('letzte: höchstens fünf, neueste zuerst', () => {
  const list = Array.from({ length: 7 }, (_, i) => rechnung({ id: `r${i}`, number: `RE-${i}`, updatedAt: i }));
  const rows = letzte(list);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => r.id), ['r6', 'r5', 'r4', 'r3', 'r2']);
});

test('Kleinunternehmer-Einstellung gilt für die Summe', () => {
  const z = kennzahlen([rechnung({ status: 'erstellt' })], HEUTE, { kleinunternehmer: true });
  assert.equal(z.monat.summe, 10000);
  assert.equal(z.jahr.summe, 10000);
});

test('neuerWeg: nur rechnung, angebot und serie', () => {
  assert.equal(neuerWeg('?neu=rechnung'), 'rechnung');
  assert.equal(neuerWeg('?neu=angebot'), 'angebot');
  assert.equal(neuerWeg('neu=Serie'), 'serie');
  assert.equal(neuerWeg('?x=1&neu=%20rechnung%20'), 'rechnung');
  for (const s of ['', '?', '?neu=', '?neu=storno', '?rechnung=abc', null, undefined]) assert.equal(neuerWeg(s), null, String(s));
});

test('ohneNeu: entfernt nur ?neu=, Rest und Anker bleiben', () => {
  assert.equal(ohneNeu('/', '?neu=rechnung'), '/');
  assert.equal(ohneNeu('/app/', '?neu=angebot&x=1', '#oben'), '/app/?x=1#oben');
  assert.equal(ohneNeu('/', ''), '/');
});

test('leererEntwurf: nur ein leerer, offener Rechnungsentwurf wird wiederverwendet', () => {
  assert.equal(istFrisch(leererEntwurf()), true);
  assert.equal(istFrisch(rechnung({ status: 'entwurf' })), false, 'mit Inhalt');
  assert.equal(istFrisch(rechnung()), false, 'abgeschlossen');
  assert.equal(istFrisch({ ...leererEntwurf(), kind: 'storno' }), false, 'Storno-Entwurf');
  assert.equal(istFrisch(null), false);
});

test('Startseite im HTML: Karte „Erste Schritte“ vorbefüllt, Kennzahlen erst später', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const start = html.slice(html.indexOf('<section id="start"'), html.indexOf('<main class="layout"'));
  // Erste Schritte sichtbar mit drei Zeilen und Fortschritt, damit beim ersten Zeichnen nichts springt
  assert.match(start, /<section class="start-karte erste-schritte" id="start-erste" aria-labelledby="start-erste-titel">/);
  assert.match(start, /<h2 id="start-erste-titel">Erste Schritte<\/h2>/);
  assert.match(start, /id="start-erste-zaehler">0 von 3</);
  assert.match(start, /role="progressbar"/);
  assert.deepEqual([...start.matchAll(/data-schritt="(\w+)"/g)].map((m) => m[1]), ['firma', 'rechnung', 'pdf']);
  // Keine doppelte Startkarte mehr, „Sicherung laden“ nicht mehr in den ersten Schritten
  assert.doesNotMatch(start, /id="start-los"|id="start-schritte"|Womit möchtest du anfangen/);
  // Nullen erst ab der ersten Rechnung (start.js schaltet um)
  assert.match(start, /id="start-kacheln"[^>]*hidden/);
  // Sicherungshinweis als ruhige Zeile im Kopf der Liste (ohne Rechnungen: „Sicherung laden“), leerer Zustand mit Illustration
  assert.match(start, /id="start-lokal"[\s\S]*#i-lock[\s\S]*Nur in diesem Browser[\s\S]*id="start-sichern"/);
  assert.match(start, /<svg class="start-leer-bild"/);
  // Nur Icons aus dem Sprite, keine Inline-Handler oder Stile
  assert.doesNotMatch(start, /\son[a-z]+=|\sstyle=/);
});

test('Erste Schritte: Reihenfolge, nächster offener Schritt, Zähler und Sichtbarkeit', () => {
  const leer = ersteSchritte({});
  assert.deepEqual(leer.schritte.map((s) => s.label), ['Firma eintragen', 'Erste Rechnung schreiben', 'Als PDF speichern']);
  assert.deepEqual(leer.schritte.map((s) => s.naechster), [true, false, false]);
  assert.equal(leer.fertig, 0);
  assert.equal(leer.sichtbar, true);
  // Firma eingetragen: Rechnung ist dran
  const firma = ersteSchritte({ firma: true });
  assert.equal(firma.fertig, 1);
  assert.equal(firma.schritte.find((s) => s.naechster).key, 'rechnung');
  // „Später“ im Onboarding, aber schon einen Entwurf geschrieben: Firma bleibt die nächste Aufgabe
  const spaeter = ersteSchritte({ rechnung: true });
  assert.equal(spaeter.schritte.find((s) => s.naechster).key, 'firma');
  assert.equal(spaeter.fertig, 1);
  // Fertige Rechnung: Karte weg (PDF zählt auch als geschrieben)
  const fertig = ersteSchritte({ firma: true, pdf: true });
  assert.equal(fertig.fertig, 3);
  assert.equal(fertig.sichtbar, false);
  assert.equal(fertig.schritte.some((s) => s.naechster), false);
  assert.equal(schritteZaehler(1, 3), '1 von 3');
});

test('Erste Schritte aus dem Speicherstand', () => {
  assert.equal(ersteSchritteAus({ invoices: [leererEntwurf()] }, { firma: false }).fertig, 0);
  const entwurf = ersteSchritteAus({ invoices: [rechnung({ status: 'entwurf' })] }, { firma: true });
  assert.equal(entwurf.fertig, 2);
  assert.equal(entwurf.schritte.find((s) => s.naechster).key, 'pdf');
  assert.equal(ersteSchritteAus({ invoices: [rechnung()] }, { firma: true }).sichtbar, false, 'abgeschlossene Rechnung');
  assert.equal(ersteSchritteAus({ invoices: [leererEntwurf()] }, { firma: true, exportiert: true }).sichtbar, false, 'Merker erster Export');
  assert.equal(ersteSchritteAus(undefined).fertig, 0);
});

test('Satz unter dem Gruß passt zu den ersten Schritten, ohne Gedankenstriche', () => {
  assert.equal(schritteSatz(3), 'Schreib deine erste Rechnung in 5 Minuten.');
  assert.equal(schritteSatz(2), 'Noch 2 Schritte bis zur ersten Rechnung.');
  assert.equal(schritteSatz(1), 'Noch ein Schritt bis zur ersten Rechnung.');
  for (const t of [...Object.values(ERSTE_SCHRITTE), schritteSatz(1), schritteSatz(2)]) assert.doesNotMatch(t, /[\u2013\u2014]/);
});

test('Startseite: Onboarding-Ende und Einstellungen zeichnen die ersten Schritte neu, Firma öffnet das Onboarding', async () => {
  const { readFile } = await import('node:fs/promises');
  const quelle = await readFile(new URL('../web/js/start.js', import.meta.url), 'utf8');
  assert.match(quelle, /addEventListener\('saldwell:onboarding-fertig', nachOnboarding\)/);
  assert.match(quelle, /getElementById\('willkommen'\)\?\.addEventListener\('close', nachOnboarding\)/);
  assert.match(quelle, /\$\('#settings'\)\.addEventListener\('close'/);
  assert.match(quelle, /new CustomEvent\('saldwell:onboarding-oeffnen'\)/);
  // Am Handy keine Tastatur beim Anlegen: Fokus auf die Überschrift
  assert.match(quelle, /fokus\(finger\(\) \? \$\('#doc-title'\) : kundenFeld\(\)\)/);
  // Zurück aus „Firma eintragen“: Fokus nicht auf der jetzt erledigten Zeile lassen
  assert.match(quelle, /matches\('#start-erste \.is-erledigt'\)\) fokus\(\$\('#start-erste \.is-naechster'\)/);
});

test('Angemeldet am Server: Zurück führt in die Übersicht /konto/, Gäste behalten die Startseite', async () => {
  const { readFile } = await import('node:fs/promises');
  const quelle = await readFile(new URL('../web/js/start.js', import.meta.url), 'utf8');
  // nur mit Brücke (Server) und Sitzung, sonst Startseite wie bisher (statischer Build hat keine Brücke)
  assert.match(quelle, /const mitUebersicht = \(\) => mitServer\(\) && angemeldet\(\);/);
  assert.match(quelle, /function zeigeStart\(\) \{\s*\/\/[^\n]*\n\s*if \(mitUebersicht\(\)\) \{ location\.assign\(UEBERSICHT\); return; \}/);
  assert.match(quelle, /const UEBERSICHT = '\/konto\/';/);
  // beim Laden kein Sprung ins Konto: Angemeldete bleiben im Editor
  assert.match(quelle, /else if \(mitUebersicht\(\)\) zeigeEditor\(\);\s*else zeigeStart\(\);/);
});

test('Gruß der Startseite: neutraler Platzhalter im HTML, start.js setzt den Gruß vor dem ersten Zeichnen', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const quelle = await readFile(new URL('../web/js/start.js', import.meta.url), 'utf8');
  assert.match(html, /<h1 id="start-titel" tabindex="-1">Hallo<\/h1>/);
  assert.match(quelle, /import \{ begruessungFuer, vornameAus \} from '\.\.\/\.\.\/shared\/begruessung\.js\?v=\d+';/);
  // in render(), also bevor zeigeStart() die Klasse start-laedt entfernt
  const render = quelle.slice(quelle.indexOf('function render()'), quelle.indexOf('function zeigeStart()'));
  assert.match(render, /\$\('#start-titel'\)\.textContent = begruessungFuer\(new Date\(\), vornameAus\(settings\?\.company\?\.contact\)\);/);
});
