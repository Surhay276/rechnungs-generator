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
