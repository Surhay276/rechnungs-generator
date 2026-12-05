import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  gastSchritte, leseFlag, schreibeGastFlag, TEXTE,
  ersterExportOffen, merkeErstenExport, kontoBekannt, sitzungAngekuendigt, erfolgsZusatz, mitBruecke, willkommenZeigen, hatZustimmung,
} from '../web/js/onboarding.js';
import { ONBOARDING_KEY as FLAG_KEY } from '../shared/speicher-schluessel.js';

const firma = { name: 'Max Muster', street: 'Hauptstraße 5', zip: '10115', city: 'Berlin', country: 'DE', taxId: '12/345/67890', vatId: '' };
const status = (store) => Object.fromEntries(gastSchritte(store).map((s) => [s.key, s.erledigt]));

test('gastSchritte: leerer Stand, nichts erledigt, feste Reihenfolge', () => {
  const schritte = gastSchritte({ settings: {}, customers: [], invoices: [{ status: 'entwurf', customer: { name: '' } }] });
  assert.deepEqual(schritte.map((s) => s.key), ['firma', 'kunde', 'rechnung', 'sicherung']);
  assert.ok(schritte.every((s) => !s.erledigt && s.label === TEXTE.schritte[s.key]));
  assert.deepEqual(status({}), { firma: false, kunde: false, rechnung: false, sicherung: false });
});

test('gastSchritte: alles erledigt', () => {
  const store = {
    settings: { company: firma, lastBackup: '2026-12-01T10:00:00.000Z' },
    customers: [],
    invoices: [{ status: 'erstellt', customer: { name: 'Kunde GmbH' } }],
  };
  assert.deepEqual(status(store), { firma: true, kunde: true, rechnung: true, sicherung: true });
});

test('gastSchritte: Kunde zählt gespeichert oder als Name im Entwurf', () => {
  assert.equal(status({ customers: [{ name: 'A' }], invoices: [] }).kunde, true);
  assert.equal(status({ invoices: [{ status: 'entwurf', customer: { name: '  ' } }] }).kunde, false);
  assert.equal(status({ invoices: [{ status: 'entwurf', customer: { name: 'B' } }] }).kunde, true);
});

test('gastSchritte: ungültige Steuernummer heißt Firma nicht erledigt', () => {
  assert.equal(status({ settings: { company: { ...firma, taxId: '123' } } }).firma, false);
});

test('Merker: eigener Schlüssel, Fehler beim Lesen und Schreiben abgefangen', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(leseFlag(storage), null);
  schreibeGastFlag({ gesehen: '2026-12-05T00:00:00.000Z' }, storage);
  schreibeGastFlag({ erledigt: '2026-12-05T00:01:00.000Z' }, storage);
  assert.deepEqual(JSON.parse(mem.get(FLAG_KEY)), { gast: { gesehen: '2026-12-05T00:00:00.000Z', erledigt: '2026-12-05T00:01:00.000Z' } });
  mem.set(FLAG_KEY, '{kaputt');
  assert.equal(leseFlag(storage), null);
  const kaputt = { getItem: () => { throw new Error('gesperrt'); }, setItem: () => { throw new Error('voll'); } };
  assert.doesNotThrow(() => schreibeGastFlag({ gesehen: 'x' }, kaputt));
});

test('Keine Gedankenstriche in den Texten', () => {
  const alle = JSON.stringify(TEXTE);
  assert.doesNotMatch(alle, /[–—]/);
});

const speicher = (start = {}) => {
  const data = new Map(Object.entries(start));
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data };
};

test('erster Export: nur beim allerersten Mal true, Merker im Onboarding-Objekt', () => {
  const st = speicher({ [FLAG_KEY]: JSON.stringify({ gast: { gesehen: '2026-12-01T08:00:00.000Z', erledigt: null } }) });
  assert.equal(ersterExportOffen(st), true);
  assert.equal(merkeErstenExport(st, '2026-12-05T09:00:00.000Z'), true);
  assert.equal(merkeErstenExport(st, '2026-12-05T10:00:00.000Z'), false);
  assert.equal(ersterExportOffen(st), false);
  assert.deepEqual(leseFlag(st).gast, { gesehen: '2026-12-01T08:00:00.000Z', erledigt: null, ersterExport: '2026-12-05T09:00:00.000Z' });
});

test('erster Export: ohne Merker und mit kaputtem Merker', () => {
  const st = speicher({ [FLAG_KEY]: '{kaputt' });
  assert.equal(ersterExportOffen(st), true);
  assert.equal(merkeErstenExport(st, '2026-12-05T09:00:00.000Z'), true);
  assert.equal(leseFlag(st).gast.ersterExport, '2026-12-05T09:00:00.000Z');
});

test('kontoBekannt: Merker der Cloud-Brücke', () => {
  assert.equal(kontoBekannt(speicher()), false);
  assert.equal(kontoBekannt(speicher({ 'saldwell:cloud:v1': '{}' })), true);
  assert.equal(kontoBekannt({ getItem: () => { throw new Error('gesperrt'); } }), false);
});

test('kontoBekannt: Sitzungs-Hinweis des Servers gilt auch mit leerem Browser', () => {
  const mitHinweis = { querySelector: (sel) => (sel === 'meta[name="saldwell-sitzung"]' ? {} : null) };
  const ohne = { querySelector: () => null };
  assert.equal(sitzungAngekuendigt(mitHinweis), true);
  assert.equal(sitzungAngekuendigt(ohne), false);
  assert.equal(kontoBekannt(speicher(), mitHinweis), true);
  assert.equal(kontoBekannt(speicher(), ohne), false);
});

test('erfolgsZusatz: Konto-Link nur mit Brücke und ohne Konto, sonst Sicherungshinweis', () => {
  assert.deepEqual(erfolgsZusatz({ bruecke: true, konto: false }), { art: 'konto', text: TEXTE.kontoSichern, href: '/konto/registrieren.html' });
  assert.equal(erfolgsZusatz({ bruecke: true, konto: true }), null);
  assert.deepEqual(erfolgsZusatz({ bruecke: false, konto: false }), { art: 'sicherung', text: TEXTE.sicherungHinweis });
  assert.deepEqual(erfolgsZusatz({ bruecke: false, konto: true }), { art: 'sicherung', text: TEXTE.sicherungHinweis });
});

test('mitBruecke: Skript der Brücke und nicht unter /app/', () => {
  const mit = { querySelector: () => ({}) };
  const ohne = { querySelector: () => null };
  assert.equal(mitBruecke(mit, '/'), true);
  assert.equal(mitBruecke(mit, '/app/index.html'), false);
  assert.equal(mitBruecke(ohne, '/'), false);
});

test('Texte ohne Gedankenstriche', () => {
  for (const t of [TEXTE.ersterExport, TEXTE.kontoSichern, TEXTE.sicherungHinweis]) assert.doesNotMatch(t, /[\u2013\u2014]/);
});

test('direktAuftrag erkennt Aufträge aus der Adresse', async () => {
  const { direktAuftrag } = await import('../web/js/onboarding.js');
  assert.equal(direktAuftrag('?neu=rechnung'), true);
  assert.equal(direktAuftrag('?kunde=abc'), true);
  assert.equal(direktAuftrag(''), false);
  assert.equal(direktAuftrag('?x=1'), false);
});

test('Willkommensseite: ohne Zustimmung immer, mit Zustimmung nur am Server einmal pro Sitzung', () => {
  const basis = { konto: false, zustimmung: false, bruecke: false, sitzungGesehen: false, auftrag: false };
  assert.equal(willkommenZeigen(basis), true);
  assert.equal(willkommenZeigen({ ...basis, auftrag: true }), true, 'Zustimmung lässt sich nicht per Link umgehen');
  assert.equal(willkommenZeigen({ ...basis, konto: true }), false);
  const zu = { ...basis, zustimmung: true };
  assert.equal(willkommenZeigen(zu), false, 'statische App: nach Zustimmung nicht mehr');
  assert.equal(willkommenZeigen({ ...zu, bruecke: true }), true, 'am Server: Frage nach dem Konto');
  assert.equal(willkommenZeigen({ ...zu, bruecke: true, sitzungGesehen: true }), false);
  assert.equal(willkommenZeigen({ ...zu, bruecke: true, auftrag: true }), false);
});

test('Zustimmung zur Datenschutzerklärung steht im Merker', () => {
  const s = speicher();
  assert.equal(hatZustimmung(s), false);
  schreibeGastFlag({ datenschutz: '2026-12-05T06:00:00.000Z' }, s);
  assert.equal(hatZustimmung(s), true);
});

test('fortschrittStaende: Firma aktiv, bei Steuer ist Firma erledigt', async () => {
  const { fortschrittStaende, ABLAUF } = await import('../web/js/onboarding.js');
  assert.deepEqual(ABLAUF, ['firma', 'steuer']);
  assert.deepEqual(fortschrittStaende('firma'), ['aktiv', 'offen']);
  assert.deepEqual(fortschrittStaende('steuer'), ['erledigt', 'aktiv']);
  assert.deepEqual(fortschrittStaende('start'), ['offen', 'offen']);
});

test('vorschauKopf: leer nur Platzhalter, beim Tippen Absenderzeile wie auf der Rechnung', async () => {
  const { vorschauKopf } = await import('../web/js/onboarding.js');
  const leer = vorschauKopf({});
  assert.equal(leer.absender.leer, true);
  assert.deepEqual(leer.name, { text: TEXTE.name, leer: true });
  assert.deepEqual(leer.ort, { text: TEXTE.vorschauOrt, leer: true });
  assert.equal(leer.steuer, null, 'Steuerzeile im Firmen-Schritt nur, wenn schon etwas drinsteht');
  assert.equal(leer.hinweis, null);

  const teil = vorschauKopf({ name: ' Max Muster ', street: '', zip: '10115', city: '' });
  assert.deepEqual(teil.absender, { text: 'Max Muster · 10115', leer: false });
  assert.deepEqual(teil.name, { text: 'Max Muster', leer: false });
  assert.equal(teil.strasse.leer, true);
  assert.deepEqual(teil.ort, { text: '10115', leer: false });

  const voll = vorschauKopf({ name: 'Max Muster', street: 'Hauptstraße 5', zip: '10115', city: 'Berlin' });
  assert.equal(voll.absender.text, 'Max Muster · Hauptstraße 5 · 10115 Berlin');
});

test('vorschauKopf: Steuerzeile und Hinweis § 19 im Steuer-Schritt', async () => {
  const { vorschauKopf } = await import('../web/js/onboarding.js');
  const { KLEINUNTERNEHMER_HINWEIS } = await import('../shared/tax.js');
  assert.deepEqual(vorschauKopf({}, { mitSteuer: true }).steuer, { text: TEXTE.vorschauSteuer, leer: true });
  assert.deepEqual(vorschauKopf({ steuer: '12/345/67890' }).steuer, { text: 'Steuernummer: 12/345/67890', leer: false });
  assert.deepEqual(vorschauKopf({ steuer: 'de 123 456 789' }).steuer, { text: 'USt-IdNr.: DE123456789', leer: false });
  assert.equal(vorschauKopf({}, { mitSteuer: true, klein: true }).hinweis, KLEINUNTERNEHMER_HINWEIS);
});

test('Neue Texte vorhanden und ohne Gedankenstriche', () => {
  for (const key of ['wegFirma', 'wegSteuer', 'wegRechnung', 'lokal', 'schrittFirma', 'schrittSteuer', 'titelFirma', 'firmaSatz',
    'weiter', 'titelSteuer', 'steuerSatz', 'mitUst', 'mitUstSatz', 'klein', 'kleinSatz', 'titelFertig', 'fertig', 'ersteRechnung', 'umsehen']) {
    assert.ok(typeof TEXTE[key] === 'string' && TEXTE[key].trim(), `TEXTE.${key} fehlt`);
    assert.doesNotMatch(TEXTE[key], /[–—]/);
  }
});

test('index.html: jedes data-wk-text und data-wk-label im Willkommen hat einen Text, alter Schalter ist weg', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const block = html.slice(html.indexOf('<dialog id="willkommen"'), html.indexOf('</dialog>', html.indexOf('<dialog id="willkommen"')));
  const schluessel = [...block.matchAll(/data-wk-(?:text|label)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(schluessel.length > 20);
  for (const k of schluessel) assert.ok(TEXTE[k], `TEXTE.${k} fehlt`);
  for (const schritt of ['start', 'firma', 'steuer', 'fertig']) assert.match(block, new RegExp(`data-wk-schritt="${schritt}"`));
  assert.doesNotMatch(block, /id="wk-klein"/);
  assert.equal((block.match(/name="wk-ust"/g) ?? []).length, 2);
});

test('index.html: alle Schritte im selben Aufbau (Inhalt, Platz für die Vorschau, Knöpfe), Titel springt nicht', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const block = html.slice(html.indexOf('<dialog id="willkommen"'), html.indexOf('</dialog>', html.indexOf('<dialog id="willkommen"')));
  // Scrollbare Seite ist kein eigener Tab-Halt
  assert.match(block, /^<dialog id="willkommen"[^>]*tabindex="-1"/);
  const teile = block.split(/(?=<(?:div|form)[^>]*data-wk-schritt=")/).slice(1);
  assert.equal(teile.length, 4);
  for (const teil of teile) {
    const name = teil.match(/data-wk-schritt="(\w+)"/)[1];
    for (const klasse of ['wk-haupt', 'wk-vorschau-platz', 'wk-aktionen']) assert.match(teil, new RegExp(`class="${klasse}"`), `${name}: ${klasse} fehlt`);
  }
});

test('Vorschau im Abschluss mit Steuerzeile; Schließen mit Überblendung, ohne auf das close-Ereignis zu warten', async () => {
  const { readFile } = await import('node:fs/promises');
  const quelle = await readFile(new URL('../web/js/onboarding.js', import.meta.url), 'utf8');
  assert.match(quelle, /const mitSteuer = aktuell === 'steuer' \|\| aktuell === 'fertig';/);
  assert.match(quelle, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(quelle, /dialog\.close\('(?:rechnung|umsehen|spaeter|weiter)'\)/, 'alle Knöpfe schließen über schliessen()');
});
