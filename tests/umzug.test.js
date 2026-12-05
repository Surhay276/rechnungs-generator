// Umzugsseite (umzug/, scripts/build-umzug.mjs): Logik und Format der Sicherung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  leseStand, istLeererEntwurf, zaehle, hatDaten, beschreibe, zuBase64, baueSicherung, sicherungsDateien,
  pruefeAppUrl, registrierenUrl, anmeldenUrl, leseMerker, merkeGesichert, UMZUG_KEY,
} from '../umzug/js/umzug-logik.js';
import { STORE_KEY } from '../shared/speicher-schluessel.js';
import { zerlegeSicherung } from '../server/import/sicherung.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function speicher(eintraege = {}) {
  const m = new Map(Object.entries(eintraege));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    m,
  };
}

const leererEntwurf = { id: 'e1', number: 'RE-1', status: 'entwurf', customer: { name: '' }, items: [{ description: '', unitPrice: '' }] };
const erstellt = {
  id: 'r1', number: 'RE-2026-001', status: 'erstellt', date: '2026-11-02', currency: 'EUR',
  customer: { name: 'Muster GmbH' }, items: [{ description: 'Beratung', quantity: '2', unitPrice: '100', taxType: 'S19' }],
  snapshot: { company: { name: 'Ich' }, kleinunternehmer: false, design: null }, lockedAt: Date.UTC(2026, 10, 2),
};
const entwurf = { id: 'r2', number: 'RE-2026-002', status: 'entwurf', customer: { name: 'Beispiel AG' }, items: [] };
const stand = (teil = {}) => ({ settings: { company: { name: '' } }, customers: [], invoices: [leererEntwurf], currentId: 'e1', ...teil });

test('leseStand: nichts, kaputt, falsche Form ergeben null', () => {
  assert.equal(leseStand(speicher()), null);
  assert.equal(leseStand(speicher({ [STORE_KEY]: '{kaputt' })), null);
  assert.equal(leseStand(speicher({ [STORE_KEY]: '{"settings":{}}' })), null);
  assert.equal(leseStand(speicher({ [STORE_KEY]: '[]' })), null);
  assert.equal(leseStand(null), null);
  assert.equal(leseStand({ getItem() { throw new Error('gesperrt'); } }), null);
  const s = stand();
  assert.deepEqual(leseStand(speicher({ [STORE_KEY]: JSON.stringify(s) })), s);
});

test('istLeererEntwurf und hatDaten: frischer Start zählt nicht', () => {
  assert.equal(istLeererEntwurf(leererEntwurf), true);
  assert.equal(istLeererEntwurf(entwurf), false);
  assert.equal(istLeererEntwurf({ ...leererEntwurf, items: [{ description: 'x' }] }), false);
  assert.equal(istLeererEntwurf({ ...leererEntwurf, status: 'erstellt' }), false);
  assert.equal(hatDaten(null), false);
  assert.equal(hatDaten(stand()), false);
  assert.equal(hatDaten(stand({ customers: [{ id: 'k1', name: 'Kunde' }] })), true);
  assert.equal(hatDaten(stand({ settings: { company: { name: 'Meine Firma' } } })), true);
  assert.equal(hatDaten(stand({ invoices: [leererEntwurf, entwurf] })), true);
});

test('zaehle und beschreibe', () => {
  const z = zaehle(stand({ invoices: [leererEntwurf, erstellt, entwurf], customers: [{ name: 'A' }, { name: '' }], settings: { company: { name: 'F' } } }));
  assert.deepEqual(z, { rechnungen: 2, erstellt: 1, entwuerfe: 1, kunden: 1, firma: true });
  assert.equal(beschreibe(z), '2 Rechnungen (1 abgeschlossen, 1 Entwurf) und 1 Kunde sowie deine Firmendaten');
  assert.equal(beschreibe({ rechnungen: 3, erstellt: 3, entwuerfe: 0, kunden: 0, firma: false }), '3 Rechnungen (3 abgeschlossen)');
  assert.equal(beschreibe({ rechnungen: 0, erstellt: 0, entwuerfe: 0, kunden: 0, firma: true }), 'deine Firmendaten');
  assert.doesNotMatch(beschreibe(z), /[–—]/);
});

test('zuBase64 wie Buffer', () => {
  const b = new Uint8Array(70_000).map((_, i) => i % 256);
  assert.equal(zuBase64(b), Buffer.from(b).toString('base64'));
  assert.equal(zuBase64(b.buffer), Buffer.from(b).toString('base64'));
});

test('baueSicherung: Format der App, vom Konto-Import lesbar', () => {
  const s = stand({ invoices: [leererEntwurf, erstellt, entwurf], customers: [{ id: 'k1', name: 'Muster GmbH' }], settings: { company: { name: 'Ich' } } });
  const jetzt = new Date(Date.UTC(2026, 11, 5, 10));
  const original = { id: 'r1', pdf: new Uint8Array([37, 80, 68, 70]), pdfName: 'RE-2026-001.pdf', xml: '<x/>', createdAt: 1 };
  const sicherung = baueSicherung(s, [original], jetzt);
  assert.equal(sicherung.app, 'rechnungs-generator');
  assert.equal(sicherung.format, 1);
  assert.equal(sicherung.exportedAt, '2026-12-05T10:00:00.000Z');
  assert.deepEqual(sicherung.store, s);
  assert.equal(sicherung.originals[0].pdf, 'JVBERg==');
  assert.equal(sicherung.originals[0].xml, '<x/>');
  // genau so, wie „Daten mitbringen“ im Konto es einliest (nach JSON hin und zurück)
  const z = zerlegeSicherung(JSON.parse(JSON.stringify(sicherung)), { jetzt: jetzt.getTime() });
  assert.equal(z.rechnungen.length, 3);
  assert.equal(z.kunden.length, 1);
  assert.equal(z.originale, 1);
  assert.deepEqual(z.fehler, []);
});

test('sicherungsDateien: eine Datei, bei Übergröße Konto-Datei ohne Originale plus Archiv', () => {
  const jetzt = new Date(Date.UTC(2026, 11, 5));
  const sicherung = baueSicherung(stand({ invoices: [erstellt] }), [{ id: 'r1', pdf: new Uint8Array(3000) }], jetzt);
  const eine = sicherungsDateien(sicherung, { jetzt });
  assert.equal(eine.length, 1);
  assert.equal(eine[0].name, 'rechnungen-sicherung-2026-12-05.json');
  assert.deepEqual(JSON.parse(eine[0].text), sicherung);

  const zwei = sicherungsDateien(sicherung, { jetzt, grenze: 1000 });
  assert.deepEqual(zwei.map((d) => [d.name, d.art]), [
    ['rechnungen-sicherung-2026-12-05.json', 'konto'],
    ['rechnungen-originale-2026-12-05.json', 'originale'],
  ]);
  assert.deepEqual(JSON.parse(zwei[0].text).originals, []);
  assert.equal(JSON.parse(zwei[1].text).originals.length, 1);
  zerlegeSicherung(JSON.parse(zwei[0].text));

  // ohne Originale nie teilen, auch über der Grenze
  const ohne = baueSicherung(stand({ invoices: [erstellt] }), [], jetzt);
  assert.equal(sicherungsDateien(ohne, { jetzt, grenze: 10 }).length, 1);
});

test('pruefeAppUrl und Ziele', () => {
  assert.equal(pruefeAppUrl('https://app.saldwell.com/'), 'https://app.saldwell.com');
  assert.equal(pruefeAppUrl(' https://saldwell.com/konto-app// '), 'https://saldwell.com/konto-app');
  assert.equal(pruefeAppUrl('http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
  assert.equal(registrierenUrl('https://app.saldwell.com'), 'https://app.saldwell.com/konto/registrieren.html');
  assert.equal(anmeldenUrl('https://app.saldwell.com/'), 'https://app.saldwell.com/konto/anmelden.html');
  for (const falsch of ['', 'app.saldwell.com', 'http://app.saldwell.com', 'javascript:alert(1)', 'https://a:b@app.saldwell.com', 'https://app.saldwell.com/?x=1', 'https://app.saldwell.com/#a']) {
    assert.throws(() => pruefeAppUrl(falsch), Error, falsch);
  }
});

test('Merker: schreiben, lesen, kaputt', () => {
  const s = speicher();
  assert.equal(leseMerker(s), null);
  assert.equal(merkeGesichert(s, new Date(Date.UTC(2026, 11, 5))), true);
  assert.deepEqual(leseMerker(s), { gesichertAm: '2026-12-05T00:00:00.000Z' });
  s.setItem(UMZUG_KEY, '{kaputt');
  assert.equal(leseMerker(s), null);
  assert.equal(merkeGesichert({ setItem() { throw new Error('voll'); } }), false);
});

test('Seite: keine Inline-Skripte oder Handler, keine Gedankenstriche, Platzhalter vorhanden', () => {
  const html = readFileSync(join(ROOT, 'umzug', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /__APP_URL__\/konto\/registrieren\.html/);
  for (const datei of ['index.html', 'js/umzug.js', 'js/umzug-logik.js']) {
    assert.doesNotMatch(readFileSync(join(ROOT, 'umzug', datei), 'utf8'), /[–—]/, datei);
  }
  assert.doesNotMatch(readFileSync(join(ROOT, 'umzug', 'js', 'umzug.js'), 'utf8'), /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('build-umzug.mjs: setzt APP_URL ein und biegt shared-Pfade um', () => {
  const ziel = join(mkdtempSync(join(tmpdir(), 'umzug-')), 'out');
  try {
    const r = spawnSync(process.execPath, ['scripts/build-umzug.mjs', ziel, '--app-url=https://app.saldwell.com/'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const html = readFileSync(join(ziel, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /__APP_URL__/);
    assert.match(html, /href="https:\/\/app\.saldwell\.com\/konto\/registrieren\.html"/);
    assert.match(readFileSync(join(ziel, 'js', 'umzug-logik.js'), 'utf8'), /from '\.\.\/shared\/speicher-schluessel\.js'/);
    for (const f of ['shared/speicher-schluessel.js', 'fonts/inter-var.woff2', 'css/umzug.css', 'js/umzug.js']) assert.ok(existsSync(join(ziel, f)), f);
    const ohne = spawnSync(process.execPath, ['scripts/build-umzug.mjs', ziel], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, APP_URL: '' } });
    assert.notEqual(ohne.status, 0);
  } finally {
    rmSync(dirname(ziel), { recursive: true, force: true });
  }
});
