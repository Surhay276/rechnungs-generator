import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { merkeErstenExport, ERSTER_EXPORT_TEXT } from '../web/js/erste-rechnung.js';
import { ONBOARDING_KEY as FLAG_KEY } from '../shared/speicher-schluessel.js';

const speicher = (start = {}) => {
  const data = new Map(Object.entries(start));
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data };
};
const merker = (st) => JSON.parse(st.data.get(FLAG_KEY));

test('erster Export: nur beim allerersten Mal true, vorhandener Merker bleibt erhalten', () => {
  // Merker wie ihn konto/js/willkommen.js anlegt
  const st = speicher({ [FLAG_KEY]: JSON.stringify({ gast: { gesehen: '2026-12-01T08:00:00.000Z', erledigt: null } }) });
  assert.equal(merkeErstenExport(st, '2026-12-05T09:00:00.000Z'), true);
  assert.equal(merkeErstenExport(st, '2026-12-05T10:00:00.000Z'), false);
  assert.deepEqual(merker(st).gast, { gesehen: '2026-12-01T08:00:00.000Z', erledigt: null, ersterExport: '2026-12-05T09:00:00.000Z' });
});

test('erster Export: ohne Merker und mit kaputtem Merker', () => {
  const leer = speicher();
  assert.equal(merkeErstenExport(leer, '2026-12-05T09:00:00.000Z'), true);
  assert.equal(merker(leer).gast.ersterExport, '2026-12-05T09:00:00.000Z');
  const st = speicher({ [FLAG_KEY]: '{kaputt' });
  assert.equal(merkeErstenExport(st, '2026-12-05T09:00:00.000Z'), true);
  assert.equal(merker(st).gast.ersterExport, '2026-12-05T09:00:00.000Z');
});

test('erster Export: gesperrter Speicher wirft nicht', () => {
  const kaputt = { getItem: () => { throw new Error('gesperrt'); }, setItem: () => { throw new Error('voll'); } };
  assert.doesNotThrow(() => merkeErstenExport(kaputt));
});

test('Erfolgskarte: nur der Titel, kein Hinweis auf Konto oder Sicherung im Browser, ohne Gedankenstriche', async () => {
  assert.doesNotMatch(ERSTER_EXPORT_TEXT, /[–—]/);
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const karte = html.slice(html.indexOf('<div id="erste-rechnung"'), html.indexOf('<!-- Summenleiste'));
  assert.match(karte, /<strong id="erfolg-titel"><\/strong>/);
  assert.doesNotMatch(karte, /erfolg-link|erfolg-hinweis/);
  const js = await readFile(new URL('../web/js/erste-rechnung.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /innerHTML|registrieren|sicherungHinweis/);
});
