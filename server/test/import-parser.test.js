// Umzug (TP14): CSV-Parser, Spalten-Erkennung, Sicherung zerlegen, Routen ohne Datenbank.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, leseCsv, dekodiere, erkenneTrennzeichen } from '../import/csv.js';
import { csvZuKunden, erkenneFormat, landCode, normiereKopf, kundenClientId, CLIENT_ID_MUSTER } from '../import/kunden.js';
import { zerlegeSicherung, isoDatum } from '../import/sicherung.js';
import { importPlugin } from '../import/index.js';
import { buildApp } from '../app.js';

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'import');
const datei = (name) => readFileSync(join(FIX, name));

// ---------- CSV ----------
test('CSV: Anführungszeichen mit "" , Trennzeichen und Zeilenumbruch im Feld', () => {
  const text = 'a;b;c\r\n"x ""y"" z";"1;2";"Zeile 1\nZeile 2"\r\n4;5;6\r\n';
  const { trennzeichen, zeilen } = parseCsv(text);
  assert.equal(trennzeichen, ';');
  assert.equal(zeilen.length, 3);
  assert.deepEqual(zeilen[1].felder, ['x "y" z', '1;2', 'Zeile 1\nZeile 2']);
  assert.equal(zeilen[1].zeile, 2);
  assert.equal(zeilen[2].zeile, 4, 'Zeilennummer zählt den Umbruch im Feld mit');
});

test('CSV: Trennzeichen Komma, Semikolon und Tab werden erkannt', () => {
  assert.equal(erkenneTrennzeichen('Name,Ort,PLZ\nA,B,C'), ',');
  assert.equal(erkenneTrennzeichen('Name;Ort;PLZ'), ';');
  assert.equal(erkenneTrennzeichen('Name\tOrt\tPLZ'), '\t');
  assert.equal(erkenneTrennzeichen('"Name, Firma";Ort'), ';', 'Komma in Anführungszeichen zählt nicht');
  assert.deepEqual(parseCsv('a\tb\n1\t"2\t3"').zeilen[1].felder, ['1', '2\t3']);
  assert.deepEqual(parseCsv('a,b\n"x, y",z').zeilen[1].felder, ['x, y', 'z']);
});

test('CSV: leere Zeilen, nur Trennzeichen, CR, letzte Zeile ohne Umbruch', () => {
  const { zeilen } = parseCsv('a;b\n\n;\r\n1;2\r3;4');
  assert.deepEqual(zeilen.map((z) => z.felder), [['a', 'b'], ['1', '2'], ['3', '4']]);
  assert.deepEqual(zeilen.map((z) => z.zeile), [1, 4, 5]);
  assert.deepEqual(parseCsv('a;"";c').zeilen[0].felder, ['a', '', 'c']);
});

test('CSV: UTF-8 mit BOM, UTF-8 ohne BOM, Windows-1252', () => {
  const utf8 = Buffer.from('Name;Ort\nMüller;Köln\n', 'utf8');
  assert.equal(dekodiere(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), utf8])).text.startsWith('Name'), true);
  assert.equal(dekodiere(utf8).kodierung, 'utf-8');
  const cp1252 = Buffer.from([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72, 0x3b, 0x80, 0x3b, 0xdf]); // Müller;€;ß
  const d = dekodiere(cp1252);
  assert.equal(d.kodierung, 'windows-1252');
  assert.equal(d.text, 'Müller;€;ß');
  const csv = leseCsv(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), utf8]));
  assert.deepEqual(csv.kopf, ['Name', 'Ort'], 'BOM landet nicht im ersten Spaltennamen');
});

// ---------- Spalten ----------
test('Spalten: Normierung und Format-Erkennung', () => {
  assert.equal(normiereKopf(' Straße (Rechnungsadresse) '), 'strasserechnungsadresse');
  assert.equal(normiereKopf('Kunden-Nr.'), 'kundennr');
  assert.equal(erkenneFormat(['Kunden-Nr.', 'Organisation', 'Strasse']), 'sevdesk');
  assert.equal(erkenneFormat(['Kundennummer', 'Firmenname', 'Straße 1']), 'lexware');
  assert.equal(erkenneFormat(['Kundennummer', 'Firmenname', 'Straße (Rechnungsadresse)']), 'lexware');
  assert.equal(erkenneFormat(['name', 'street', 'city']), 'allgemein');
});

test('Länder: Namen DE/EN und Codes', () => {
  assert.equal(landCode('Österreich'), 'AT');
  assert.equal(landCode('austria'), 'AT');
  assert.equal(landCode('Deutschland'), 'DE');
  assert.equal(landCode(''), 'DE');
  assert.equal(landCode('ch'), 'CH');
  assert.equal(landCode('Vereinigtes Königreich'), 'GB');
  assert.equal(landCode('UK'), 'GB');
  assert.equal(landCode('Atlantis'), null);
});

test('client_id: Kundennummer, Sonderzeichen, ohne Nummer', () => {
  assert.equal(kundenClientId('sevdesk', { reference: '1000' }), 'csv-sevdesk-1000');
  const sonder = kundenClientId('lexware', { reference: 'K 10/7' });
  assert.match(sonder, CLIENT_ID_MUSTER);
  assert.notEqual(sonder, kundenClientId('lexware', { reference: 'K_10_7' }));
  const ohne = kundenClientId('allgemein', { reference: '', name: 'A', email: '', zip: '1' });
  assert.match(ohne, /^csv-[0-9a-f]{40}$/);
  assert.equal(kundenClientId('allgemein', { reference: '', name: 'a', email: '', zip: '1' }), ohne);
  assert.match(kundenClientId('x', { reference: 'z'.repeat(80) }), CLIENT_ID_MUSTER);
});

test('sevdesk-Beispiel: alle 6 Kunden richtig abgebildet', () => {
  const r = csvZuKunden(leseCsv(datei('sevdesk-kontakte.csv')));
  assert.equal(r.format, 'sevdesk');
  assert.deepEqual(r.fehler, []);
  assert.equal(r.kunden.length, 6);
  const [firma, privat, at] = r.kunden;
  assert.deepEqual(firma, {
    id: 'csv-sevdesk-1000', name: 'Müller & Söhne GmbH', street: 'Königsallee 12', zip: '40212', city: 'Düsseldorf',
    country: 'DE', email: 'buchhaltung@mueller-soehne.example', vatId: 'DE123456789', reference: '1000', isPublic: false,
  });
  assert.equal(privat.name, 'Jürgen Schröder');
  assert.equal(privat.street, 'Lindenweg 3, Hinterhaus');
  assert.equal(at.country, 'AT');
  assert.equal(at.vatId, 'ATU12345678');
  assert.equal(r.kunden[4].name, 'Bäckerei "Zum Weißen Ross" e.K.');
  for (const k of r.kunden) assert.match(k.id, CLIENT_ID_MUSTER);
});

test('Lexware-Beispiel (Windows-1252): alle 6 Kunden, Adresszusatz, Österreich', () => {
  const csv = leseCsv(datei('lexware-office-kontakte.csv'));
  assert.equal(csv.kodierung, 'windows-1252');
  const r = csvZuKunden(csv);
  assert.equal(r.format, 'lexware');
  assert.deepEqual(r.fehler, []);
  assert.equal(r.kunden.length, 6);
  assert.equal(r.kunden[0].name, 'Gärtnerei Grünfeld GmbH & Co. KG');
  assert.equal(r.kunden[0].street, 'Am Fließ 4, Gebäude B');
  assert.equal(r.kunden[1].name, 'Käthe Weiß');
  assert.equal(r.kunden[2].country, 'AT');
  assert.equal(r.kunden[2].email, 'buero@moebel.example', 'zweite E-Mail-Spalte, wenn die erste leer ist');
  assert.equal(r.kunden[4].country, 'DE', 'leeres Land = DE');
  assert.equal(r.kunden[5].country, 'CH');
});

test('Allgemein (Tab): Straße + Hausnummer, englische Länder, Fehlerzeilen', () => {
  const r = csvZuKunden(leseCsv(datei('allgemein-tab.csv')));
  assert.equal(r.format, 'allgemein');
  assert.equal(r.kunden.length, 2);
  assert.equal(r.kunden[0].street, 'Gartenweg 5a');
  assert.equal(r.kunden[1].country, 'AT');
  assert.deepEqual(r.fehler.map((f) => f.zeile), [4, 5]);
  assert.match(r.fehler[0].grund, /Name/);
});

test('Gleicher Kunde zweimal in der Datei wird gemeldet', () => {
  const r = csvZuKunden(leseCsv('Kundennummer;Name\n1;A\n1;B\n'));
  assert.equal(r.kunden.length, 1);
  assert.deepEqual(r.fehler, [{ zeile: 3, grund: 'Derselbe Kunde steht schon in Zeile 2.' }]);
});

// ---------- Sicherung ----------
test('Sicherung zerlegen: Entwurf, erstellte Rechnung, Kunden, Originale', () => {
  const daten = JSON.parse(datei('sicherung-beispiel.json'));
  const t = zerlegeSicherung(daten);
  assert.equal(t.rechnungen.length, 2);
  const [erstellt, entwurf] = t.rechnungen;
  assert.equal(erstellt.status, 'erstellt');
  assert.equal(erstellt.finalizedAt.toISOString(), '2026-10-15T10:30:00.000Z');
  assert.equal(erstellt.issueDate, '2026-10-15');
  assert.equal(typeof erstellt.totalGrossCents, 'number');
  assert.equal(entwurf.status, 'entwurf');
  assert.equal(entwurf.finalizedAt, null);
  assert.equal(t.kunden.length, 2);
  assert.equal(t.originale, 1);
  assert.deepEqual(t.fehler, []);
});

test('Sicherung: falsche Datei, zu viele Rechnungen, kaputte Einträge', () => {
  assert.throws(() => zerlegeSicherung({ foo: 1 }), (e) => e.statusCode === 400 && e.code === 'keine_sicherung');
  assert.throws(() => zerlegeSicherung({ app: 'rechnungs-generator', format: 2, store: { settings: {}, invoices: [] } }), (e) => e.code === 'sicherung_format');
  const viele = { app: 'rechnungs-generator', format: 1, store: { settings: {}, invoices: Array.from({ length: 5001 }, (_, i) => ({ id: `r${i}` })) } };
  assert.throws(() => zerlegeSicherung(viele), (e) => e.statusCode === 413 && /5000/.test(e.message));
  const t = zerlegeSicherung({ app: 'rechnungs-generator', store: { settings: {}, invoices: [{ id: 'a b' }, 7, { id: 'ok', status: 'erstellt', updatedAt: 'x' }], customers: [{ name: '' }, { name: 'Ohne ID' }] } }, { jetzt: Date.UTC(2026, 0, 1) });
  assert.equal(t.rechnungen.length, 1);
  assert.equal(t.rechnungen[0].finalizedAt.toISOString(), '2026-01-01T00:00:00.000Z', 'ohne Zeitstempel: jetzt');
  assert.ok(t.rechnungen[0].data.snapshot, 'alte erstellte Rechnung bekommt eingefrorene Firmendaten');
  assert.equal(t.rechnungen[0].totalGrossCents, null);
  assert.equal(t.kunden.length, 1);
  assert.match(t.kunden[0].clientId, /^imp-[0-9a-f]{40}$/);
  assert.equal(t.fehler.length, 3);
  assert.equal(isoDatum('2026-02-30'), null);
});

// ---------- Routen ohne Datenbank ----------
let app;
before(async () => {
  app = await buildApp({ logger: false, production: false, konto: false });
  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);
  app.addHook('onRequest', async (request) => {
    const h = request.headers['x-test-konto'];
    if (h) request.konto = JSON.parse(h);
  });
  const keinPool = { query: async () => { throw new Error('keine DB im Test'); }, getConnection: async () => { throw new Error('keine DB'); } };
  await app.register(importPlugin, { pool: keinPool });
  app.post('/api/__echo', async (request) => ({ typ: typeof request.body, body: request.body }));
  await app.ready();
});
after(() => app?.close());

const KONTO = JSON.stringify({ user: { id: '01TESTUSER0000000000000000', emailVerified: true }, company: { id: '01TESTFIRMA000000000000000' } });

test('Routen: ohne Anmeldung 401', async () => {
  const r1 = await app.inject({ method: 'POST', url: '/api/import/sicherung', payload: {} });
  assert.equal(r1.statusCode, 401);
  assert.equal(r1.json().code, 'auth_required');
  const r2 = await app.inject({ method: 'POST', url: '/api/import/kunden', headers: { 'content-type': 'text/csv' }, payload: 'Name\nA' });
  assert.equal(r2.statusCode, 401);
});

test('Routen: verständliche Fehler für falsche Sicherung, kaputtes JSON, zu große CSV, fehlende Namensspalte', async () => {
  const h = { 'x-test-konto': KONTO };
  const r1 = await app.inject({ method: 'POST', url: '/api/import/sicherung', headers: h, payload: { app: 'x' } });
  assert.equal(r1.statusCode, 400);
  assert.equal(r1.json().code, 'keine_sicherung');
  const r2 = await app.inject({ method: 'POST', url: '/api/import/sicherung', headers: { ...h, 'content-type': 'application/json' }, payload: '{kaputt' });
  assert.equal(r2.statusCode, 400);
  assert.equal(r2.json().code, 'keine_sicherung');
  assert.match(r2.json().error, /Sicherung/);
  const gross = Buffer.alloc(5 * 1024 * 1024 + 10, 0x41);
  const r3 = await app.inject({ method: 'POST', url: '/api/import/kunden', headers: { ...h, 'content-type': 'text/csv' }, payload: gross });
  assert.equal(r3.statusCode, 413);
  assert.equal(r3.json().code, 'import_zu_gross');
  assert.match(r3.json().error, /5 MB/);
  const r4 = await app.inject({ method: 'POST', url: '/api/import/kunden', headers: { ...h, 'content-type': 'text/csv; charset=utf-8' }, payload: 'Ort;PLZ\nKöln;50667\n' });
  assert.equal(r4.statusCode, 400);
  assert.equal(r4.json().code, 'csv_spalten');
  const r5 = await app.inject({ method: 'POST', url: '/api/import/kunden', headers: { ...h, 'content-type': 'text/csv' }, payload: '' });
  assert.equal(r5.statusCode, 400);
});

test('CSV-Parser bleibt im Plugin: andere Routen behalten text/plain als Text', async () => {
  const r = await app.inject({ method: 'POST', url: '/api/__echo', headers: { 'content-type': 'text/plain' }, payload: 'hallo' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), { typ: 'string', body: 'hallo' });
  const r2 = await app.inject({ method: 'POST', url: '/api/__echo', headers: { 'content-type': 'text/csv' }, payload: 'a;b' });
  assert.equal(r2.statusCode, 415);
});
